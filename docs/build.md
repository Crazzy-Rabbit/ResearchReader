# 从源码运行 ResearchReader

需要 Python 3.12。在项目根目录打开终端，为项目创建独立环境。

### Windows PowerShell

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
```

### macOS

```sh
python3.12 -m venv .venv
source .venv/bin/activate
```

### 安装依赖并启动

```sh
python -m pip install -r requirements.txt
python -B -X utf8 launch.pyw
```

### 测试

```sh
python -B -m unittest discover -s tests -q
```

### 构建离线安装包

在独立的源码目录中运行以下命令。第一步下载指定版本的运行环境和依赖，第二步把打好的压缩包放入 `dist`。

```sh
python packaging/fetch.py
python packaging/build.py
```

默认构建全部平台。只需要一个平台时，在两条命令末尾加上相同的平台名。可选 `Windows-x64`、`macOS-AppleSilicon` 或 `macOS-Intel`。

[返回首页](../README.md)
