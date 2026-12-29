# 科研文献管理 · ResearchReader

**从已有的 PDF 文件夹开始，边读边记，再回到原文。** 中文界面，支持长英文标题、双栏论文、多标签阅读、正文与附件对读。文献、笔记和检索索引保存在当前电脑。首次使用无需注册账号、配置服务器或安装 Python。

[下载 v1.0.0](https://github.com/Crazzy-Rabbit/ResearchReader/releases/tag/v1.0.0) · [完整图文指南](docs/guide.md) · [数据与备份](#数据与备份) · [常见问题](#常见问题) · [源码与构建](#源码与构建)

![左边读原文，右边记笔记](docs/images/reader.png)

> 本页截图来自独立的演示库。所有示例论文、图表、数字和笔记都是模拟内容。安装后得到的是空文献库。

## 1　下载并安装

在「关于本机」或 Windows 的「系统信息」确认处理器类型。下载下表对应的 ZIP，完整解压。发布页的 Source code 用于开发。

| 电脑 | 离线安装包 | 启动方法 |
|---|---|---|
| Windows 10 / 11，Intel 或 AMD 64 位 | [Windows x64](https://github.com/Crazzy-Rabbit/ResearchReader/releases/download/v1.0.0/ResearchReader-1.0.0-Windows-x64.zip) | 解压后进入 ResearchReader，双击 `Install.cmd`。以后使用桌面或开始菜单中的 ResearchReader |
| macOS 14 或更新，Apple 芯片 | [Mac Apple Silicon](https://github.com/Crazzy-Rabbit/ResearchReader/releases/download/v1.0.0/ResearchReader-1.0.0-macOS-AppleSilicon.zip) | 在访达中解压，把 ResearchReader.app 拖入「应用程序」，双击打开 |
| macOS 14 或更新，Intel 芯片 | [Mac Intel](https://github.com/Crazzy-Rabbit/ResearchReader/releases/download/v1.0.0/ResearchReader-1.0.0-macOS-Intel.zip) | 与 Apple 芯片版相同，注意选择 Intel 安装包 |

- Windows 也可以直接使用解压目录中的 `Start.cmd`。请保留同级的 app 和 python 目录。安装版与便携启动共用当前用户的文献库。
- v1.0.0 没有商业代码签名或 Apple 公证。系统可能提示未识别的开发者。请先核对来源和发布页的 SHA256SUMS.txt，遵循系统及单位设备的安全要求。
- 程序优先使用已安装的 Chrome 或 Edge 独立窗口。也可在默认浏览器中运行。界面连接本机 `127.0.0.1:47824`，不对局域网开放。建议使用近期版本的 Chrome 或 Edge。
- 初次导入会复制 PDF 并创建索引和备份。请预留足够空间，建议至少能容纳两份文献及其索引。

## 2　把原有文件夹变成文献库

假设你平时这样整理文献。

```text
Literature/
├── 统计遗传方法/
│   ├── 共享信号_paper.pdf
│   └── 共享信号_SoM.pdf
├── 多组学分析/
│   └── 蛋白质组/
│       └── QTL mapping.pdf
└── 群体遗传学/
    └── Ancestry.pdf
```

1. 首次启动选择 `Literature` 这一层。也可以粘贴绝对路径后点「预览目录」。
2. 保持「沿用已有分类」勾选。第一层子目录成为分类，更深的子目录成为标签。根目录的论文使用根目录名。取消勾选可尝试按标题、文件名和内置研究方向归类。
3. 核对数量后点「确认导入」。原件保持不变，PDF 文件名会作为识别别名。相同内容只保存一份，匹配明确的同目录 `_paper` 和 `_SoM` 配对为正文与附件。其他补充材料可在「新文献」或文献详情中调整归属。
4. 打开「全部文献」查看按添加时间排序的记录。在「文献分类 → 原始文件夹」查看目录层级。仅导入不会把论文标为已读。
5. 以后把新论文放进原文件夹。每次启动会检查新增文件，也可点「同步文献」。需要追加其他位置，使用左下「设置 → 导入与同步文件夹」。停止同步会保留已导入内容。

![导入前预览各目录的 PDF 数量，路径已遮挡](docs/images/folder.png)

![导入后的别名、英文题名和正文附件归属](docs/images/library.png)

## 3　从读一篇到读一组

| 想做的事 | 操作 |
|---|---|
| 快速判断要不要精读 | 在「全部文献」切换列表、封面或预览。可以先「临时阅读」，再决定是否入库 |
| 做阅读记录 | 「今日阅读」只需填写标题。库中已有论文请从详情进入阅读，直接在右侧填写笔记，避免重复录入 |
| 读论文和补充材料 | 在阅读器点「正文与附件」。正文留在左侧，右侧独立翻阅附录、方法或证明 |
| 留下次阅读的位置 | 按 Alt+N，选择章节、写一句断点备注。正文和附件可以各留多个章节点 |
| 把一组论文放在一起 | 在「全部文献」创建专题组，进入阅读队列调整顺序。可以分别保存专题工作空间 |
| 回顾与筛选 | 从批注、阅读笔记、动态集合、组会候选及日历回到原文。组会评价可随时修改 |

**同一问题，跨篇串读。** 在阅读器按 Ctrl+F，点「正文＋附件 → 专题串读」，选择专题、文章和是否包含附件。输入 `eQTL | expression quantitative trait loci；colocalization`。分号划分关键词组，竖线连接同义词。勾选「同页包含全部词」可缩小结果，展开「匹配选项」可设置大小写、整词、连字符和排除页。用左右方向键浏览上下文，点「打开原文」核对。常用组合可以存成方案。

![在一个专题内逐段阅读各篇文献的命中上下文](docs/images/serial.png)

**读公式，找定义。** 选中文字点「速查」或按 Alt+Q，查看正文及附件的定义候选。需要准确记录时，选中解释该符号的原文，点「设为定义」。符号含义可能随章节变化，建议保留出处并自行核对。

![定位符号在正文和补充材料中的定义](docs/images/definition.png)

**读结果，保留图表。** 点「框选」拖出图片并选「固定图表」，再选中说明文字点「固定图注」。浮窗可以折叠、换边、拖动或关闭。需要比对多篇文章时，改选「加入对照」，可微调边框、同步缩放、交换位置、隐藏来源和收藏组合。

![图表和图注停留在侧边，正文继续滚动](docs/images/figure.png)

更多操作见 [完整图文指南](docs/guide.md)，包括阅读现场、批注与摘录、方法库、版本及附件管理、统计、导出和常用快捷键。

## 数据与备份

| 内容 | 位置 |
|---|---|
| Windows 用户数据 | `%LOCALAPPDATA%\ResearchReader\data` |
| Mac 用户数据 | `~/Library/Application Support/ResearchReader/data` |
| 阅读记录、草稿、批注 | `library.sqlite3` |
| 归档 PDF、索引、同步目录设置 | `pdf/`、`search.sqlite3`、`folders.json` |
| 数据库快照及备份附件 | `backups/`、`backups/attachments/` |
| 跨电脑迁移 | `migration/` |

- 运行期间按日创建本机备份。「更多工具 → 备份与导出」可手动备份、检查完整性并进行恢复。恢复会替换当前文献库，操作前程序先做安全备份。
- **换电脑请使用「创建迁移包」。** 将自己导出的 ZIP 放到新电脑「迁移目录」，刷新，先点「校验并加入备份」，再从备份列表恢复。源目录是电脑本地设置，请在新电脑重新选择。仅重新导入 PDF 不会带回笔记。
- 迁移包包含文献和个人记录，未加密。请妥善保管，在另一块硬盘保存副本。升级时先完成备份，退出旧窗口，等待本机服务结束后安装。不要把数据目录当作安装文件删除。
- 公开版默认关闭联网。可选公共书目检索、订阅及书目补全会按设置发送检索式或文献标识符等查询信息。Codex 提问需要另行安装和登录 CLI，只在你确认后发送手动输入的问题。不要把私人材料粘贴到联网提问框。程序不会自动将 PDF 和个人笔记作为提问材料。

## 常见问题

**为什么 PDF 数量比文献数量多？** 正文可以带多个附件或不同版本，相同文件还会按内容去重。在文献详情检查附件归属。

**为什么有些段落搜不到？** 初次导入后索引需要时间。扫描件、公式字形或双栏阅读顺序会影响检索，可在当前页使用本地识字，或手工框选、建立定义关联。文内匹配属于定位线索。

**误删或移动了原始文件怎么办？** 归档副本仍可阅读。把原件放回同步目录后重新同步，内容一致时会尝试更新路径。对同一路径直接覆盖了文件的情况，建议用版本管理明确添加新版。

**如何退出或排查启动问题？** 关闭所有阅读窗口后本机服务会延迟退出。若下次打开仍是旧页面，可先保存笔记、关闭窗口，等待约两分钟再启动。请检查数据目录的 `reader.log`，反馈问题时隐去个人路径和文献内容。

## 源码与构建

源码运行使用 Python 3.12。创建虚拟环境后安装 `requirements.txt`，执行 `python -B -X utf8 launch.pyw`。运行时不需要打包工具。

```sh
python -m venv .venv
# Windows PowerShell
.\.venv\Scripts\Activate.ps1
# macOS 终端改用 source .venv/bin/activate
python -m pip install -r requirements.txt
python -B -m unittest discover -s tests -q
python -B -X utf8 launch.pyw
```

在独立源码检出目录执行下列命令生成三种架构的 ZIP，也可以在两条命令后都指定同一个平台名 `Windows-x64`、`macOS-AppleSilicon` 或 `macOS-Intel`。构建阶段需要联网下载固定版本的运行时和依赖。安装包不包含开发库或示例 PDF。

```sh
python packaging/fetch.py
python packaging/build.py
```

应用代码位于 `reader/`，前端位于 `static/`，打包工具位于 `packaging/`。程序仅面向个人、本机使用。

## 使用授权

本项目原创代码和文档按 [MIT-NC 自定义非商业许可](LICENSE) 提供，商业用途须另行取得书面许可。第三方依赖保留各自许可，详见 [第三方组件说明](THIRD_PARTY.md)。
