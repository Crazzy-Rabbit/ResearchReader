# 科研文献管理 ResearchReader

把已经整理好的文献文件夹导入，边读 PDF 边记笔记。切换正文和附件、对照多篇论文，或从上次标记的位置接着读。无需注册，日常阅读可以离线完成。

[下载 v1.1.0](https://github.com/Crazzy-Rabbit/ResearchReader/releases/tag/v1.1.0)　[完整图文指南](docs/guide.md)　[功能图集](docs/gallery.md)　[备份与换机](#数据与备份)

![OSCA 论文和阅读笔记并排显示](docs/images/osca.png)

## 安装

在「关于本机」或 Windows 的「系统信息」确认处理器类型。下载下表对应的 ZIP，完整解压。发布页的 Source code 用于开发。

| 电脑 | 离线安装包 | 启动方法 |
|---|---|---|
| Windows 10 / 11，Intel 或 AMD 64 位 | [Windows x64](https://github.com/Crazzy-Rabbit/ResearchReader/releases/download/v1.1.0/ResearchReader-1.1.0-Windows-x64.zip) | 解压后进入 ResearchReader，双击 `Install.cmd`。以后使用桌面或开始菜单中的 ResearchReader |
| macOS 14 或更新，Apple 芯片 | [Mac Apple Silicon](https://github.com/Crazzy-Rabbit/ResearchReader/releases/download/v1.1.0/ResearchReader-1.1.0-macOS-AppleSilicon.zip) | 在访达中解压，把 ResearchReader.app 拖入「应用程序」，双击打开 |
| macOS 14 或更新，Intel 芯片 | [Mac Intel](https://github.com/Crazzy-Rabbit/ResearchReader/releases/download/v1.1.0/ResearchReader-1.1.0-macOS-Intel.zip) | 与 Apple 芯片版相同，注意选择 Intel 安装包 |

- Windows 也可以直接使用解压目录中的 `Start.cmd`。请保留同级的 app 和 python 目录。安装版与便携启动共用当前用户的文献库。
- v1.1.0 没有商业代码签名或 Apple 公证。系统可能提示未识别的开发者。请先核对来源和发布页的 SHA256SUMS.txt，遵循系统及单位设备的安全要求。
- 程序优先使用已安装的 Chrome 或 Edge 独立窗口。也可在默认浏览器中运行。界面连接本机 `127.0.0.1:47824`，不对局域网开放。建议使用近期版本的 Chrome 或 Edge。
- 初次导入会复制 PDF 并创建索引和备份。请预留足够空间，建议至少能容纳两份文献及其索引。

## 第一次使用

1. 打开「从已有文献开始」，选择平时存放论文的上层文件夹。预览目录和数量后确认导入。
2. 在「新文献」检查别名、正文和补充材料。导入不会把文章标为已读。以后照常往原目录放 PDF，打开程序和阅读期间都会检查新增文件。
3. 点文章看预览，选「并排阅读」。右边可以粘贴截图、编辑富文本，草稿自动保存。准备结束时保存笔记，或留下断点备注。

![别名和题名并列显示](docs/images/real-library.png)

## 这一版的阅读体验

**连续滚动。** 优先绘制原文，滚动停下再处理可选文字和引用链接。缩放时保留当前页预览。长文可用缩略图、目录和页边批注跳转。

**公式逐行阅读。** 打开公式预览，点「逐行推导」。方向键切换上下行，点「定位原文」核对符号。这里展示论文已有的推导，识别依赖 PDF 文字层。

![跨族裔联合分析论文中的原始公式](docs/images/formula.png)

**正文与附件。** 点可识别的章节、附录、补充说明、公式或证明引用，保留正文，在另一侧查看出处。定位不准时，用「正文＋附件」统一搜索。

![原文保留在左边，右边定位到补充材料的小节](docs/images/linked.png)

**单独看一张子图。** 进入图表浏览，选「子图」框出需要的面板，核对图注并保存。可收藏、与正文对照或回到原图。

![单独查看图中一个面板及说明](docs/images/subfigure.png)

**自定义分类。** 在「文献分类」的「我的分类」里建立多层目录。一篇文献可以放进多个分类，父级计数自动去重。调整分类不会移动磁盘文件。

**自定义按键。** 在设置的「阅读手势与快捷键」录制常用组合。支持检查冲突和恢复默认设置。

![多级分类与批量整理](docs/images/classes.png)

## 用 Edge 和阅读器接力批注

打开工具栏的「PDF 批注同步与撤销」。公开版默认关闭写入，开启后适用于整个库。首次使用建议先拿一篇副本试一下。

- 选中文字添加高亮，改色、删除或撤销后，阅读器把更改写到同步目录中首个可用原件。没有可用原件时使用本机批注副本。已离线的同步文件可能需要重新连接。
- 在 Edge 编辑后先保存，再回到阅读器。可点「检查外部更改」。另一边若一直打开旧版，请重新打开文件。两边各自保留撤销历史。
- 批注文字跟随 PDF，右边的阅读笔记仅保存在文献库。要写入之前积累的标记，选择「写入已有批注」。
- 同一条同时修改时先检查冲突。自动写入前保留当天首次和最近一次的文件。签名、加密或被占用的文件可能无法写回。特殊批注、手写笔迹和任意颜色在不同查看器中可能有差异。

![批注开关、撤销和原文件位置](docs/images/sync.png)

## 还可以做什么

| 阅读任务 | 可用功能 |
|---|---|
| 整理文献 | 列表、封面与预览，别名，标签，项目，动态集合，批量整理，重复与版本，临时阅读 |
| 阅读长文 | 多标签与分组，垂直标签，专注模式，双栏、裁边、放大镜，目录，图表，参考文献并排阅读 |
| 精读方法 | 公式与符号速查，定理与证明，原文段落悬浮对照，图注暂存，快照与多区域对照 |
| 读一组论文 | 专题工作空间，队列，跨文献关键词串读，同类章节连续阅读，跨篇批注回顾 |
| 找回进度 | 历史与快速返回，书签，断点备注，阅读现场，缩略图上的批注分布 |
| 留下记录 | 今日阅读，富文本与截图，历史版本，知识摘录，方法库与对照矩阵，术语，阅读日历，组会候选 |
| 复用材料 | 论文证据溯源，写作素材，引用网络，Word 引用，Markdown 和表格导出 |
| 可选联网 | 书目检索与补全，订阅追踪，手动确认的科研提问模板 |

![在同一专题逐篇查看命中段落](docs/images/serial.png)

[查看各项功能的操作步骤和更多示例](docs/guide.md)

## 数据与备份

| 内容 | 位置 |
|---|---|
| Windows 用户数据 | `%LOCALAPPDATA%\ResearchReader\data` |
| Mac 用户数据 | `~/Library/Application Support/ResearchReader/data` |
| 阅读记录、草稿、批注 | `library.sqlite3` |
| 归档 PDF、索引、同步目录设置 | `pdf/`、`search.sqlite3`、`folders.json` |
| 批注写入前备份、带批注副本 | `annotation-backups/`、`annotated/` |
| 数据库快照及备份附件 | `backups/`、`backups/attachments/` |
| 跨电脑迁移 | `migration/` |

- 运行期间按日创建本机备份。「更多工具里的备份与导出」可手动备份、检查完整性并进行恢复。恢复会替换当前文献库，操作前程序先做安全备份。
- **换电脑请使用「创建迁移包」。** 将自己导出的 ZIP 放到新电脑「迁移目录」，刷新，先点「校验并加入备份」，再从备份列表恢复。源目录是电脑本地设置，请在新电脑重新选择。仅重新导入 PDF 不会带回笔记。
- 迁移包包含文献和个人记录，未加密。请妥善保管，在另一块硬盘保存副本。升级时先完成备份，退出旧窗口，等待本机服务结束后安装。不要把数据目录当作安装文件删除。
- 公开版默认关闭联网。可选公共书目检索、订阅及书目补全会按设置发送检索式或文献标识符等查询信息。Codex 提问需要另行安装和登录 CLI，只在你确认后发送手动输入的问题。不要把私人材料粘贴到联网提问框。程序不会自动将 PDF 和个人笔记作为提问材料。

## 常见问题

**为什么 PDF 数量比文献数量多？** 正文可以带多个附件或不同版本，相同文件还会按内容去重。在文献详情检查附件归属。

**为什么有些段落搜不到？** 初次导入后索引需要时间。扫描件、公式字形或双栏阅读顺序会影响检索，可在当前页使用本地识字，或手工框选、建立定义关联。文内匹配属于定位线索。

**误删或移动了原始文件怎么办？** 归档副本仍可阅读。把原件放回同步目录后重新同步，内容一致时会尝试更新路径。若同名 PDF 正文有变化，请在「重复与版本」或附件中核对新旧版本。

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

## 示例来源

截图来自独立演示库。论文图文摘自以下开放论文，按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 展示，做了界面缩放、局部裁切和定位标记。原文权利归各论文作者。其余示例为模拟数据。安装包不含论文 PDF 或个人笔记。

- Futao Zhang 等，[OSCA](https://doi.org/10.1186/s13059-019-1718-z)，Genome Biology，2019。
- Xiaotong Wang 等，[Multiancestry conditional and joint analysis applied to GWAS summary statistics](https://doi.org/10.1038/s41588-026-02799-1)，Nature Genetics，2026。
- Yuxin Zou 等，[Fast and flexible joint fine-mapping of multiple traits via the Sum of Single Effects model](https://doi.org/10.1038/s41588-025-02486-7)，Nature Genetics，2026。
