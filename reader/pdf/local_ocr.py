"""On-demand recognition. Only local pixels are passed to the Windows OCR engine."""
import base64
from io import BytesIO
import json
import os
from pathlib import Path
import re
import subprocess
import threading

from flask import request, jsonify
from PIL import Image, ImageOps
from reader.pdf import engine as pdfengine
from reader import storage as s


engine = threading.Lock()


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS ocr_pages(
        digest TEXT, page INTEGER, text TEXT NOT NULL, changed TEXT, PRIMARY KEY(digest,page))""")


def recognize(png):
    import sys
    if sys.platform=='darwin':
        import tempfile
        with engine, tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/'selection.png'
            path.write_bytes(png)
            script=Path(__file__).resolve().parents[1]/'resources'/'recognize.jxa'
            try:
                result=subprocess.run(['/usr/bin/osascript','-l','JavaScript',str(script),str(path)],
                                      capture_output=True,timeout=60,check=True)
                return dict(text=result.stdout.decode('utf8').strip(),language='Vision')
            except (OSError,subprocess.SubprocessError) as exc:
                raise ValueError('本机 Vision 识字未完成，请检查 macOS 版本或缩小选区。') from exc
    powershell=Path(os.environ.get("SystemRoot",r"C:\Windows"))/'System32'/'WindowsPowerShell'/'v1.0'/'powershell.exe'
    script=(Path(__file__).resolve().parents[1]/'resources'/'recognize.ps1').read_text(encoding='utf8')
    try:
        with engine:
            r=subprocess.run([str(powershell),'-NoProfile','-NonInteractive','-Command',script],
                input=base64.b64encode(png),capture_output=True,timeout=60,
                creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        if r.returncode:
            if b'OCR_LANGUAGE_UNAVAILABLE' in r.stderr:
                raise ValueError('请在 Windows 语言设置中安装对应语言的文字识别组件。')
            raise ValueError('本机文字识别未完成，请尝试缩小选区或检查 Windows 的文字识别组件。')
        result=json.loads(r.stdout.decode('utf-8-sig'))
    except (OSError,subprocess.TimeoutExpired,json.JSONDecodeError):
        raise ValueError('无法使用本机 Windows 文字识别，请重试。') from None
    text='\n'.join(result['lines'])
    text=re.sub(r'(?<=[\u3400-\u9fff]) +(?=[\u3400-\u9fff])','',text)
    return {'text':text,'language':result['language']}


def image_data(content):
    if len(content)>24*1024**2:
        raise ValueError('图片较大，请选择更小的区域。')
    try:
        with Image.open(BytesIO(content),formats=("PNG","JPEG","WEBP","BMP","GIF")) as im:
            if im.width*im.height>40_000_000:
                raise ValueError('图片尺寸过大，请先裁剪')
            im=ImageOps.exif_transpose(im).convert('RGBA')
            im.thumbnail((2800,2800))
            if max(im.size)<1100:
                im=im.resize((im.width*2,im.height*2),Image.Resampling.LANCZOS)
            bg=Image.new('RGB',im.size,'white')
            bg.paste(im,mask=im.getchannel('A'))
            out=BytesIO()
            bg.save(out,'PNG')
            return out.getvalue()
    except (OSError,Image.DecompressionBombError):
        raise ValueError('无法读取图片，请尝试 PNG 或 JPEG。') from None


def register(app):
    @app.post('/api/recognize')
    def recognize_page():
        if 'image' in request.files:
            with s.connect() as db:
                s.check_epoch(db,request.form)
            return jsonify(recognize(image_data(request.files['image'].read(24*1024**2+1))))
        body=request.get_json()
        with s.connect() as db:
            s.check_epoch(db,body)
            if body.get('sha'):
                row=db.execute('SELECT content FROM shots WHERE sha=?',(body['sha'],)).fetchone()
                if not row:
                    raise ValueError('找不到对应的笔记截图。')
                content=row[0]
            else:
                digest=body.get('digest','')
                page=body.get('page')
                if type(page) is not int or not 1<=page<=2147483647:
                    raise ValueError('页码不正确，请重新选择。')
                if body.get('save'):
                    db.execute('BEGIN IMMEDIATE')
                    s.check_epoch(db,body)
                row=db.execute("SELECT pdf FROM papers WHERE digest=? AND digest!=''",(digest,)).fetchone()
                if not row or page<1 or Path(row[0]).name!=row[0]:
                    raise ValueError('请重新打开文献，选择要识别的页码。')
                path=s.PDF/row[0]
                old=db.execute('SELECT text,changed FROM ocr_pages WHERE digest=? AND page=?',(digest,page)).fetchone()
                if body.get('save'):
                    if (old['changed'] if old else '')!=body.get('changed',''):
                        raise ValueError('其他窗口已保存本页文字，请先复制当前内容再重新打开。')
                    try:
                        with pdfengine.open(path) as doc:
                            if page>doc.page_count:
                                raise IndexError
                    except Exception:
                        raise ValueError('请检查 PDF 文件或页码。') from None
                    value=body.get('text','')
                    if not isinstance(value,str) or len(value)>250000:
                        raise ValueError('每页文字最多 25 万字。')
                    value=value.strip()
                    if not value:
                        raise ValueError('没有可保存的文字。')
                    changed=s.now_stamp()
                    db.execute("INSERT OR REPLACE INTO ocr_pages VALUES(?,?,?,?)",(digest,page,value,changed))
                    return jsonify(changed=changed)
                if old and not body.get('again'):
                    return jsonify(text=old['text'],changed=old['changed'],saved=True)
        if body.get('sha'):
            return jsonify(recognize(image_data(content)))
        try:
            with pdfengine.open(path) as doc:
                sheet=doc[page-1]
                scale=min(4,2650/max(sheet.rect.width,sheet.rect.height))
                png=sheet.get_pixmap(matrix=pdfengine.Matrix(scale,scale),alpha=False).tobytes("png")
        except Exception:
            raise ValueError('无法渲染该页，请使用框选识字。') from None
        return jsonify(**recognize(png),changed=old['changed'] if old else '')
