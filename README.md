# 科研文献管理 ResearchReader

用 ResearchReader 读论文，可以在左边看 PDF，在右边记笔记。需要核对附录时，直接在右边打开补充材料，左边的正文还停在刚才那一段。

导入已有的文献文件夹就能开始。论文和笔记都存在自己的电脑上，不用注册，也可以离线阅读。

[下载安装](#下载和安装)　[使用指南](docs/guide.md)　[功能图集](docs/gallery.md)　[备份和换机](docs/guide.md#备份和换电脑)

![左边是 OSCA 论文中的图 1，右边可记录科学问题、研究方法和核心发现](docs/images/osca.png)

## 下载和安装

### Windows 10 或 11

[下载 Windows 64 位版](https://github.com/Crazzy-Rabbit/ResearchReader/releases/download/v1.2.0/ResearchReader-1.2.0-Windows-x64.zip)　适用于 Intel 或 AMD 处理器

1. 右键点击下载的压缩包，选择解压全部文件。
2. 打开解压后的 `ResearchReader` 文件夹，双击 `Install.cmd`。
3. 安装完成后，程序会自动打开。以后从桌面上的 **ResearchReader** 图标打开。

### Mac

[下载 Apple 芯片版](https://github.com/Crazzy-Rabbit/ResearchReader/releases/download/v1.2.0/ResearchReader-1.2.0-macOS-AppleSilicon.zip)　[下载 Intel 版](https://github.com/Crazzy-Rabbit/ResearchReader/releases/download/v1.2.0/ResearchReader-1.2.0-macOS-Intel.zip)　需要 macOS 14 或更高版本

不确定选哪个？点屏幕左上角的苹果菜单，打开「关于本机」。看到 Apple M 系列芯片就选 Apple 芯片版，看到 Intel 就选 Intel 版。

双击压缩包解压，把 `ResearchReader.app` 拖到「应用程序」文件夹，再双击打开。

<details>
<summary>系统提示无法验证开发者，怎么办？</summary>

v1.2.0 没有代码签名或 Apple 公证。如果系统拦截了安装，请先确认文件来自[本项目的发布页](https://github.com/Crazzy-Rabbit/ResearchReader/releases/tag/v1.2.0)。如果是学校或单位管理的电脑，可能需要联系管理员。

</details>

<details>
<summary>已经在用旧版，升级后还要重新导入吗？</summary>

同一台电脑、同一个系统账户下，直接升级即可。先保存笔记，在「备份与导出」里点「立即备份」。备份完成后退出旧版，等约两分钟再安装。重新打开后，原有的文献和笔记还在。换电脑请用[整库迁移](docs/guide.md#备份和换电脑)。

</details>

## 导入第一批论文

假设你的「文献」文件夹里已经分好了「群体遗传学」「多组学」和「学位论文」。**选一次「文献」就够了**，不用逐个导入子文件夹。

1. 在「从已有文献开始」里点「选择文件夹」，选中「文献」。
2. 保留「沿用已有分类」。核对预览里的文件夹和 PDF 数量，点「确认导入」。
3. 打开「全部文献」。如果你把 PDF 取名为 `OSCA.pdf`，可以直接搜 `OSCA`，也可以搜英文标题。

导入时，程序会复制一份 PDF，原文件留在原处。以后照常把新论文放进原来的文件夹，程序打开时会自动检查，也会在阅读期间定期同步。

![文献列表里，简短的 PDF 文件名显示在英文题名上方](docs/images/real-library.png)

## 边读边记

在文章标题下点「并排阅读」。选中原文中的一句话，点「笔记」，再选「核心发现」，这句话就会放进右边的笔记里。图表截图也可以直接粘贴。

- **今天先读到这儿。** 保持「在读」，等底部显示草稿已保存。下次从「继续阅读」回到上次的位置。
- **已经读完了。** 把状态改成「已读」或「精读」，核对阅读日期，点「保存修改」。当天的阅读量按这个日期统计。

## 阅读时常用的操作

| 想做什么 | 第一步 |
| --- | --- |
| [放大一行小字](docs/guide.md#一句话跨了两页怎么一起摘下来) | 指向那一行，按住 `Ctrl` 滚动滚轮，Mac 用 `⌘` |
| [摘录跨页的句子](docs/guide.md#一句话跨了两页怎么一起摘下来) | 按住鼠标从上一页拖到下一页，松开后点「笔记」 |
| [把正文和补充材料放在一起看](docs/guide.md#对照正文和补充材料) | 点「正文与附件」，再点栏顶的定理或公式提示，另一边会翻到相应位置 |
| [找出公式里一个符号的定义](docs/guide.md#公式和符号) | 鼠标停在符号上，点浮窗里的页码核对原文 |
| [看着图读结果](docs/guide.md#图表和原文对照) | 框选图表，点「固定图表」，翻页时图会留在旁边 |
| [比较几篇论文的 Methods](docs/guide.md#一起读几篇论文) | 在「全部文献」点「批量整理」，勾选论文后点「按章节阅读」 |
| [让 Edge 显示画过的重点](docs/guide.md#用-edge-读同一份-pdf) | 在阅读器里打开「PDF 批注同步与撤销」，先核对要修改的文件 |
| [找回误删的高亮](docs/guide.md#找回删掉的批注) | 打开「PDF 批注同步与撤销」，点「批注历史」 |
| [整理磁盘上的 PDF](docs/guide.md#给-pdf-改名或换个文件夹) | 在「原始文件夹」找到文件，点「整理」预览新名字和位置 |

![左边看定理，右边读证明。鼠标停在 X 上就能查看定义和出处](docs/images/hover.png)

## 会改动原来的 PDF 吗？

导入和记笔记都不会改动原文件。默认情况下，高亮也只保存在文献库。

在「原始文件夹」里改显示名称也不会改原件。只有勾选「同时移动或重命名原 PDF」并确认后，磁盘上的位置或文件名才会改变。

如果开启「保存时同步写入本机 PDF」，批注就会写进文件。**把 PDF 发给别人时，对方也能看到这些批注。** 右侧的阅读笔记不会写进 PDF。

如果要换电脑，请先[创建整库迁移包](docs/guide.md#备份和换电脑)。只复制原来的 PDF 文件夹，带不走阅读记录、笔记和自定义分类。

## 使用许可

原创代码和文档采用 [MIT-NC 非商业许可](LICENSE)。[第三方组件](THIRD_PARTY.md)和[截图中的论文](docs/gallery.md#论文出处)各自保留原许可。

[从源码运行和打包](docs/build.md)
