"""Install for the current Windows account, keeping the library separate from program files."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import uuid

HERE=Path(__file__).resolve().parent
home=Path(os.environ['LOCALAPPDATA'])/'ResearchReader'
home.mkdir(exist_ok=True)
version=(HERE/'app'/'standalone.flag').read_text().strip()
install=home/'versions'/('v'+version+'-'+uuid.uuid4().hex[:7])
print('Installing ResearchReader',version, flush=True)
for folder in ['app','python']:
    shutil.copytree(HERE/folder, install/folder)
ps=r"""
$ErrorActionPreference='Stop'
$root=$env:READER_INSTALL_ROOT
$exe=Join-Path $root 'python\pythonw.exe'
$launch=Join-Path $root 'app\launch.pyw'
$ws=New-Object -ComObject WScript.Shell
foreach($loc in 'Desktop','Programs'){
    $link=$ws.CreateShortcut((Join-Path ($ws.SpecialFolders.Item($loc)) 'ResearchReader.lnk'))
    $link.TargetPath=$exe
    $link.WorkingDirectory=Join-Path $root 'app'
    $link.Arguments='-E -s -B -X utf8 "'+$launch+'"'
    $link.IconLocation=(Join-Path $root 'app\static\journal.ico')+',0'
    $link.Save()
}
"""
subprocess.run([str(Path(os.environ['SystemRoot'])/'System32/WindowsPowerShell/v1.0/powershell.exe'),
                '-NoProfile','-NonInteractive','-Command',ps],env={**os.environ,'READER_INSTALL_ROOT':str(install)},check=True)
print('Installed. Open ResearchReader from your desktop.')
subprocess.Popen([str(install/'python/pythonw.exe'),'-E','-s','-B','-X','utf8',str(install/'app/launch.pyw')],
                 cwd=install/'app',creationflags=subprocess.CREATE_NO_WINDOW)
