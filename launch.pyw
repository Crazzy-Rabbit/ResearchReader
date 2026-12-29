"""Desktop launcher for 科研文献管理. Uses only the loopback interface."""
import ctypes
import logging
import os
import subprocess
import sys
import threading
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PACKAGED = (ROOT/'standalone.flag').is_file()
if PACKAGED:
    home = Path(os.environ['LOCALAPPDATA']) if os.name=='nt' else Path.home()/'Library/Application Support'
    DATA = home/'ResearchReader'/'data'
else:
    DATA = ROOT/'data'
os.chdir(ROOT)
dlls = Path(sys.base_prefix) / "Library" / "bin"
if os.name=='nt' and dlls.is_dir():
    dll_handle = os.add_dll_directory(str(dlls))
    os.environ["PATH"] = str(dlls) + os.pathsep + os.environ.get("PATH", "")


def main():
    # The desktop shortcut always uses the installed library.
    os.environ["READER_DATA"] = str(DATA)
    os.environ["READER_PORT"] = "47824" if PACKAGED else "47823"
    if PACKAGED:
        os.environ.pop('READER_REFERENCE',None)
        os.environ.pop('READER_SECOND',None)
        os.environ.pop('PYTHONPATH',None)
        os.environ.pop('PYTHONHOME',None)
    from reader import app
    from reader import storage
    from waitress import create_server

    # A second double-click opens the same library without starting another listener.
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    def active():
        try:
            with opener.open(app.URL + "/api/status", timeout=1) as r:
                return b"ResearchReader" in r.read()
        except OSError:
            return False

    owner = False
    if not active():
        storage.init()
        try:
            server = create_server(app.app, host="127.0.0.1", port=app.PORT,
                                   max_request_body_size=1024**3, threads=6)
        except OSError:
            time.sleep(0.5)
            if not active():
                raise RuntimeError("本地端口已占用，请关闭冲突的程序。")
        else:
            owner = True
            threading.Thread(target=server.run, daemon=True).start()
            threading.Thread(target=app.daily_backup, daemon=True).start()
            threading.Thread(target=app.watch.run, daemon=True).start()
            if not active():
                raise RuntimeError("无法连接本地文献库。")
    reuse = "--reuse-window" in sys.argv
    if len(sys.argv) == 3 and sys.argv[1] == "--open-pdf":
        from reader.library import filebridge
        filebridge.enqueue(sys.argv[2])
        reuse = filebridge.activate()
    candidates = [
        Path(os.environ["ProgramFiles"]) / "Google/Chrome/Application/chrome.exe",
        Path(os.environ["ProgramFiles(x86)"]) / "Microsoft/Edge/Application/msedge.exe",
        Path(os.environ["ProgramFiles"]) / "Microsoft/Edge/Application/msedge.exe",
    ] if os.name=='nt' else [
        Path('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
        Path('/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'),
        Path.home()/'Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    ]
    browser = next((p for p in candidates if p.is_file()), None)
    if reuse:
        proc = None
    elif browser:
        proc = subprocess.Popen([str(browser), "--app=" + app.URL, "--no-first-run",
                                "--user-data-dir=" + str((DATA.parent if PACKAGED else ROOT) / ".window"),
                                "--no-default-browser-check", "--disable-sync",
                                "--disable-background-mode", "--disable-extensions",
                                "--disable-background-networking", "--no-proxy-server",
                                "--window-size=1340,910"])
    else:
        if os.name=='nt':
            os.startfile(app.URL)
        else:
            subprocess.Popen(['/usr/bin/open',app.URL])
        proc = None
    if owner:
        # Chromium may hand a window off to a running instance. Keep serving it while in use.
        while True:
            time.sleep(3)
            if (proc is None or proc.poll() is not None) and time.monotonic() - app.last_seen > 90:
                with storage.LOCK:
                    if time.monotonic() - app.last_seen > 90:
                        break
        server.close()


if __name__ == "__main__":
    try:
        DATA.mkdir(parents=True,exist_ok=True)
        logging.basicConfig(filename=DATA / "reader.log", encoding="utf-8", level=logging.WARNING)
        main()
    except Exception as exc:
        logging.exception("Startup failed")
        msg=f"启动失败\n{exc}\n\n日志位置  {DATA / 'reader.log'}"
        if os.name=='nt':
            ctypes.windll.user32.MessageBoxW(0,msg,"科研文献管理",16)
        else:
            subprocess.run(['/usr/bin/osascript','-e','on run argv','-e',
                            'display alert "科研文献管理" message (item 1 of argv)','-e','end run',msg])
        sys.exit(1)
