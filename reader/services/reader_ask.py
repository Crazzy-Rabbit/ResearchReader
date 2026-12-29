"""One-off text questions. This module has no access to document or note APIs."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
from threading import Lock

from flask import request, jsonify
from reader import storage as s

BUSY = Lock()
DISABLED = ('shell_tool', 'unified_exec', 'shell_snapshot', 'apps', 'plugins', 'hooks',
            'multi_agent', 'image_generation', 'in_app_browser', 'skill_search', 'tool_suggest')


def executable():
    if os.name!='nt':
        import shutil
        path=shutil.which('codex',path=os.environ.get('PATH','')+':/opt/homebrew/bin:/usr/local/bin')
        if path:return path
        raise ValueError('请先安装并登录本机 Codex CLI。')
    node = Path(os.environ.get('ProgramFiles', r'C:\Program Files')) / 'nodejs'
    for prefix in (node / 'node_global', node):
        path = prefix / ('node_modules/@openai/codex/node_modules/@openai/'
                         'codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe')
        if path.is_file():
            return str(path)
    raise ValueError('没有找到本机 Codex CLI，请检查安装位置。')


def ask(question):
    cli = executable()
    env = {k:v for k,v in os.environ.items() if k.upper() in {
        'USERPROFILE','HOME','TMPDIR','TEMP','TMP','LOCALAPPDATA','APPDATA','SYSTEMROOT','WINDIR','PROGRAMFILES',
        'PROGRAMDATA','PATH','PATHEXT','COMSPEC','HOMEDRIVE','HOMEPATH','CODEX_HOME'}}
    with tempfile.TemporaryDirectory(prefix='reader-question-') as tmp:
        dest = Path(tmp) / 'answer.txt'
        kwargs = dict(cwd=tmp, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                      creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        try:
            login = subprocess.run([cli,'login','status'], timeout=10, **kwargs)
            if login.returncode or b'chatgpt' not in (login.stdout + login.stderr).lower():
                raise ValueError('请先在本机以 ChatGPT 账号登录 Codex，未发送问题。')
            # Read-only alone still lets view_image read a local screenshot. Restrict
            # input modalities in a disposable copy of the CLI's own bundled catalog.
            bundled = subprocess.run([cli,'debug','models','--bundled'], timeout=10, **kwargs)
            model = 'gpt-5.4-mini'
            try:
                catalog = json.loads(bundled.stdout)
                entry = next(m for m in catalog['models'] if m['slug'] == model)
                entry.update(input_modalities=['text'],tool_mode='none',shell_type='disabled',
                             apply_patch_tool_type=None,experimental_supported_tools=[],
                             include_skills_usage_instructions=False)
                catalog['models'] = [entry]
            except (KeyError,TypeError,ValueError,StopIteration):
                raise ValueError('当前 Codex 版本无法设置纯文本模式，未发送问题。') from None
            profile = Path(tmp) / 'text-only.json'
            profile.write_text(json.dumps(catalog),encoding='utf-8')
            cmd = [cli,'exec','-m',model,'-c','model_catalog_json='+json.dumps(str(profile)),
                   '--ephemeral','--ignore-user-config','--skip-git-repo-check',
                   '-s','read-only','--color','never','-o',str(dest)]
            for flag in DISABLED:
                cmd.extend(['--disable',flag])
            for option in ('mcp_servers={}', 'project_doc_max_bytes=0', 'features.code_mode=false',
                           'web_search="disabled"', 'features.memories=false',
                           'developer_instructions="Answer the typed question in Chinese using only general knowledge. Never access files, tools or external resources."'):
                cmd.extend(['-c',option])
            result = subprocess.run([*cmd,'-'], input=question.encode('utf-8'), timeout=120, **kwargs)
            if result.returncode or not dest.is_file() or dest.is_symlink():
                raise ValueError('Codex 未能回答，请检查登录状态、额度、网络和 CLI 版本。')
            answer = dest.read_text(encoding='utf-8').strip()
            if not answer:
                raise ValueError('Codex 没有返回文本。')
            return answer
        except subprocess.TimeoutExpired:
            raise ValueError('Codex 等待超时，未自动重发。') from None
        except OSError:
            raise ValueError('无法启动本机 Codex 或读取结果。') from None


def register(app):
    @app.post('/api/reader-ask')
    def submit_question():
        b = request.get_json()
        if (not isinstance(b,dict) or set(b) != {'epoch','confirm','question'}
                or b.get('confirm') is not True or not isinstance(b.get('question'),str)
                or not 1 <= len(b['question'].strip()) <= 800 or '\0' in b['question']):
            raise ValueError('只接受预览并确认过的简短文本问题。')
        with s.connect() as db:
            s.check_epoch(db,b)
        if not BUSY.acquire(blocking=False):
            raise s.Conflict('上个问题还在处理中，请稍等。')
        try:
            return jsonify(answer=ask(b['question'].strip()))
        finally:
            BUSY.release()
