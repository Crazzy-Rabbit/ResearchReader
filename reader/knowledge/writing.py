"""Rich-text operations keep a searchable, portable plain-text counterpart."""
from html import escape

NOTE_FIELDS = ('question', 'methods', 'findings', 'insight')


def clean_ops(ops, text):
    if not ops:
        return []
    if not isinstance(ops, list):
        raise ValueError("笔记格式不正确，请保留窗口并重试。")
    result, plain = [], []
    for op in ops:
        insert = op.get('insert') if isinstance(op,dict) else None
        if isinstance(insert,str):
            plain.append(insert)
        elif isinstance(insert,dict) and isinstance(insert.get('formula'),str):
            insert = {'formula': insert['formula']}
            plain.append('$'+insert['formula']+'$')
        else:
            raise ValueError("笔记中包含无法存储的内容。")
        part = {'insert':insert}
        attrs = op.get('attributes') or {}
        keep = {k:True for k in ('bold','italic','underline','strike') if attrs.get(k) is True}
        for k, values in [('script',('sub','super')),('list',('bullet','ordered'))]:
            if attrs.get(k) in values:
                keep[k] = attrs[k]
        if keep:
            part['attributes'] = keep
        result.append(part)
    if ''.join(plain).strip()!=text.strip():
        raise ValueError("笔记格式和原文不同步，请保留窗口并重试。")
    return result


def clean_fields(rich, fields, template):
    if not isinstance(rich,dict):
        raise ValueError('笔记格式无效')
    values = {k:fields[k] for k in NOTE_FIELDS}
    if isinstance(template,dict) and isinstance(template.get('fields',{}),dict):
        values.update({'t:'+k:v for k,v in template.get('fields',{}).items() if isinstance(v,str)})
    return {k:clean_ops(rich[k],text) for k,text in values.items() if rich.get(k) and text.strip()}


def markdown(text, ops):
    if not ops:
        return '  \n'.join(text.splitlines())
    lines, line, number = [], '', 0
    for op in ops:
        a = op.get('attributes',{})
        value = op['insert']
        if isinstance(value,dict):
            line+='$'+value['formula']+'$'
            continue
        for i,chunk in enumerate(value.split('\n')):
            if i:
                mode=a.get('list')
                number=number+1 if mode=='ordered' else 0
                prefix = '- ' if mode=='bullet' else (f'{number}. ' if number else '')
                lines.append(prefix+line)
                line=''
            if chunk:
                content=escape(chunk,quote=False)
                for k,fmt in [('bold','**'),('italic','*'),('strike','~~')]:
                    if a.get(k):
                        content=fmt+content+fmt
                if a.get('underline'):
                    content='<u>'+content+'</u>'
                if a.get('script'):
                    tag='sub' if a['script']=='sub' else 'sup'
                    content=f'<{tag}>'+content+f'</{tag}>'
                line+=content
    if line:
        lines.append(line)
    return '  \n'.join(lines)
