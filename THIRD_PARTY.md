# Third-party components

The non-commercial license in this repository applies only to original ResearchReader materials. The components below retain their own copyright, licenses and notices.

| Component | Location and notices |
| --- | --- |
| Mozilla PDF.js and its bundled assets | [PDF.js](https://github.com/mozilla/pdf.js) · [License](static/pdfjs/LICENSE) · CMaps, fonts, color profiles and WebAssembly codecs carry additional notices in their own directories. |
| KaTeX | [KaTeX](https://github.com/KaTeX/KaTeX) · [License](static/offline/katex/LICENSE). |
| Quill | [Quill](https://github.com/slab/quill) · [License](static/offline/quill/LICENSE) and the adjacent third-party notices. |
| Python | CPython 3.12 from [python-build-standalone](https://github.com/astral-sh/python-build-standalone). Build URLs and SHA-256 values are recorded in [platforms.json](packaging/platforms.json). The unmodified runtime archive contents include the Python license and bundled dependency notices. |
| pypdfium2 and PDFium | [pypdfium2](https://github.com/pypdfium2-team/pypdfium2) and [PDFium](https://pdfium.googlesource.com/pdfium/). See the pypdfium2 distribution's licenses directory for the binding, PDFium and its bundled components. |
| PDF annotation support | [pikepdf](https://github.com/pikepdf/pikepdf) and [qpdf](https://github.com/qpdf/qpdf). See the bundled wheel notices for these components and their dependencies. |
| Python packages | [Pinned versions](requirements.txt) and [per-platform wheel hashes](packaging/wheels.json). Original licenses, notices and metadata are preserved in the installed distributions. |

In Windows ZIPs the runtime is under ResearchReader/python. In macOS bundles it is under Contents/Resources/python. Installed package notices are in the corresponding Lib/site-packages or lib/python3.12/site-packages directory. The browser and optional Codex CLI are external applications. No personal library is supplied.
