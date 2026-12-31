# 署名 · Attribution

本项目自有代码以 [GPL-3.0](LICENSE) 发布。第三方组件、星图与数据遵循各自的许可，相关全文存于 [`licenses/`](licenses/)．本文档列出在转载项目代码、星图、数据时与署名相关的注意事项。

The project's own code is released under [GPL-3.0](LICENSE). Third-party components, charts and data keep their own licenses; full texts are in [`licenses/`](licenses/). This document lists what must be credited when the project's code, charts or data are reused.

## 外部库

外部库合并存放于 [`cc-vendor.js`](vendor/js/cc-vendor.js) 与 [`cc-annotation.js`](vendor/js/cc-annotation.js)，许可全文见 [`licenses/code/`](licenses/code/)．

| 名称 | 版本 | 用途 | 版权人 | 许可 |
|---|---|---|---|---|
| [OpenLayers](https://openlayers.org/) | 10.10.0 | 地图引擎 | OpenLayers Contributors | [BSD-2-Clause](licenses/code/OpenLayers-10.10.0-BSD-2-Clause.txt) |
| [Allmaps](https://allmaps.org/) | 1.0.0-beta | 配准变换 | Bert Spaan、Manuel Claeys Bouuaert | [MIT](licenses/code/Allmaps-1.0.0-beta.86-MIT.txt) |
| [proj4js](https://github.com/proj4js/proj4js) | 2.22.0 | 投影换算 | Mike Adair、Richard Greenwood、Didier Richard、Stephen Irons、Olivier Terral、Calvin Metcalf | [MIT](licenses/code/proj4js-2.22.0-MIT.txt) |
| [zod](https://zod.dev/) | 4.3.6 | 数据校验 | Colin McDonnell | [MIT](licenses/code/zod-4.3.6-MIT.txt) |
| [ml-matrix](https://github.com/mljs/matrix) | 6.15.0 | 矩阵运算 | Michaël Zasso | [MIT](licenses/code/ml-matrix-6.15.0-MIT.txt) |
| [RBush](https://github.com/mourner/rbush) | 4.0.1 | 空间索引 | Volodymyr Agafonkin | [MIT](licenses/code/rbush-4.0.1-MIT.txt) |

随库一并打包的其余组件见 [`bundled-dependencies.txt`](licenses/code/bundled-dependencies.txt)．

## 字体

字体在运行时从 [Google Fonts](https://fonts.google.com/) 加载，本项目不分发字体文件。

| 名称 | 版权人 | 许可 |
|---|---|---|
| [STIX Two Text](https://github.com/stipub/stixfonts) | The STIX Fonts Project Authors | [SIL OFL 1.1](https://openfontlicense.org/) |
| [Noto Serif SC](https://fonts.google.com/noto/specimen/Noto+Serif+SC) | Adobe | [SIL OFL 1.1](https://openfontlicense.org/) |
| [Noto Serif HK](https://fonts.google.com/noto/specimen/Noto+Serif+HK) | Adobe | [SIL OFL 1.1](https://openfontlicense.org/) |
| [Noto Serif JP](https://fonts.google.com/noto/specimen/Noto+Serif+JP) | Adobe | [SIL OFL 1.1](https://openfontlicense.org/) |

## 星图

图库共 146 幅，目录见 [`library.json`](data/charts/library.json)．苏州石刻天文图由黄裳绘于 1190 年，王致远刻于 1247 年。丢勒星图为 1515 年木刻，拜耳星图出自 1603 年的 *Uranometria*，赫维留星图出自 1690 年的 *Firmamentum Sobiescianum*。

| 星图 | 作者 | 机构 | 来源 | 许可 |
|---|---|---|---|---|
| 苏州石刻天文图 | 黄裳、王致远 | 京都大学理学研究科 | [京都大学贵重资料数字档案](https://rmda.kulib.kyoto-u.ac.jp/) | [CC BY 4.0](licenses/data/CC-BY-4.0.txt) |
| 朝鲜盖图星图 | 佚名 | David Rumsey Map Collection、Stanford Libraries | [互联网档案馆](https://archive.org/details/dr_korean-celestial-and-zodiacal-constellation-chart-11806001) | [CC BY-NC-SA 3.0](licenses/data/CC-BY-NC-SA-3.0.txt) |
| 丢勒星图 | Albrecht Dürer | National Gallery of Art, Washington | [National Gallery of Art](https://www.nga.gov/) | [CC0 1.0](licenses/data/CC0-1.0.txt) |
| 拜耳星图 | Johann Bayer | ETH-Bibliothek Zürich | [e-rara](https://www.e-rara.ch/zut/content/titleinfo/77412) | [公有领域](licenses/data/PDM-1.0.txt) |
| 赫维留星图 | Johannes Hevelius | ETH-Bibliothek Zürich | [e-rara](https://www.e-rara.ch/zut/content/titleinfo/133457) | [公有领域](licenses/data/PDM-1.0.txt) |
| IAU 星座图 | Roger Sinnott、Rick Fienberg、Alan MacRobert | IAU、Sky & Telescope | [IAU](https://iauarchive.eso.org/public/themes/constellations/) | [CC BY 4.0](licenses/data/CC-BY-4.0.txt) |

丢勒星图与 IAU 星座图存于 [`data/charts/`](data/charts/)，其余在运行时从各图书馆加载，本项目不分发其图像。

转载苏州石刻天文图时，须按[京都大学的规定](https://rmda.kulib.kyoto-u.ac.jp/reuse)注明所藏机构与所作改动。朝鲜盖图星图不得商用。

## 星空

恒星、星官、星座与银河的数据存于 [`data/sky/`](data/sky/)．

| 数据 | 来源 | 作者 | 许可 |
|---|---|---|---|
| 恒星的位置与星等 | [HYG 星表](https://codeberg.org/astronexus/hyg) | astronexus | [CC BY-SA 4.0](licenses/data/CC-BY-SA-4.0.txt) |
| 星官的连线与距星 | [Stellarium](https://github.com/Stellarium/stellarium) | 孙殳玮 | [CC BY-SA 4.0](licenses/data/CC-BY-SA-4.0.txt) |
| 星座的连线 | [Stellarium](https://github.com/Stellarium/stellarium) | Stellarium 开发者 | [CC BY-SA 4.0](licenses/data/CC-BY-SA-4.0.txt) |
| 星座的边界 | [Stellarium](https://github.com/Stellarium/stellarium) | [Pierre Barbier](https://pbarbier.com/constellations/) | [CC BY-SA 4.0](licenses/data/CC-BY-SA-4.0.txt) |
| 银河的亮度 | [Gaia DR3](https://www.cosmos.esa.int/gaia) | ESA / Gaia / DPAC | [CC BY-NC 3.0 IGO](https://creativecommons.org/licenses/by-nc/3.0/igo/) |

银河的亮度图 [`milky-way.webp`](data/sky/milky-way.webp) 由暗于 10 等的恒星汇总而成，经平滑并扣除背景，不得商用。岁差采用 IAU 2006 模型，详见 [Capitaine, Wallace & Chapront 2003](https://doi.org/10.1051/0004-6361:20031539)．

## 姊妹项目

| 项目 | 用途 | 所涉文件 | 版权人 | 许可 |
|---|---|---|---|---|
| [SubstellarAtlas](https://github.com/Higashimado/SubstellarAtlas) | 星名与译名 | [`xingguan.song.json`](data/sky/xingguan.song.json)、[`constellations.iau.json`](data/sky/constellations.iau.json) | Higashimado | [CC BY-SA 4.0](licenses/data/CC-BY-SA-4.0.txt) |
| [SubstellarAtlas](https://github.com/Higashimado/SubstellarAtlas) | 银河亮度图 | [`milky-way.webp`](data/sky/milky-way.webp) | Higashimado | [CC BY-NC 3.0 IGO](https://creativecommons.org/licenses/by-nc/3.0/igo/) |

---

## Vendor

Bundled into [`cc-vendor.js`](vendor/js/cc-vendor.js) and [`cc-annotation.js`](vendor/js/cc-annotation.js); full license texts are in [`licenses/code/`](licenses/code/).

| Name | Version | Purpose | Copyright | License |
|---|---|---|---|---|
| [OpenLayers](https://openlayers.org/) | 10.10.0 | Map engine | OpenLayers Contributors | [BSD-2-Clause](licenses/code/OpenLayers-10.10.0-BSD-2-Clause.txt) |
| [Allmaps](https://allmaps.org/) | 1.0.0-beta | Georeferencing transformations | Bert Spaan, Manuel Claeys Bouuaert | [MIT](licenses/code/Allmaps-1.0.0-beta.86-MIT.txt) |
| [proj4js](https://github.com/proj4js/proj4js) | 2.22.0 | Projections | Mike Adair, Richard Greenwood, Didier Richard, Stephen Irons, Olivier Terral, Calvin Metcalf | [MIT](licenses/code/proj4js-2.22.0-MIT.txt) |
| [zod](https://zod.dev/) | 4.3.6 | Data validation | Colin McDonnell | [MIT](licenses/code/zod-4.3.6-MIT.txt) |
| [ml-matrix](https://github.com/mljs/matrix) | 6.15.0 | Matrix computation | Michaël Zasso | [MIT](licenses/code/ml-matrix-6.15.0-MIT.txt) |
| [RBush](https://github.com/mourner/rbush) | 4.0.1 | Spatial index | Volodymyr Agafonkin | [MIT](licenses/code/rbush-4.0.1-MIT.txt) |

The other components bundled with these are in [`bundled-dependencies.txt`](licenses/code/bundled-dependencies.txt).

## Fonts

Fonts are loaded at runtime from [Google Fonts](https://fonts.google.com/); the project distributes no font files.

| Name | Copyright | License |
|---|---|---|
| [STIX Two Text](https://github.com/stipub/stixfonts) | The STIX Fonts Project Authors | [SIL OFL 1.1](https://openfontlicense.org/) |
| [Noto Serif SC](https://fonts.google.com/noto/specimen/Noto+Serif+SC) | Adobe | [SIL OFL 1.1](https://openfontlicense.org/) |
| [Noto Serif HK](https://fonts.google.com/noto/specimen/Noto+Serif+HK) | Adobe | [SIL OFL 1.1](https://openfontlicense.org/) |
| [Noto Serif JP](https://fonts.google.com/noto/specimen/Noto+Serif+JP) | Adobe | [SIL OFL 1.1](https://openfontlicense.org/) |

## Charts

The library holds 146 charts, listed in [`library.json`](data/charts/library.json). The Suzhou planisphere was drawn by Huang Shang in 1190 and engraved by Wang Zhiyuan in 1247. The Dürer charts are woodcuts of 1515, the Bayer charts come from *Uranometria* of 1603, and the Hevelius charts come from *Firmamentum Sobiescianum* of 1690.

| Chart | Author | Institution | Source | License |
|---|---|---|---|---|
| Suzhou planisphere | Huang Shang, Wang Zhiyuan | Graduate School of Science, Kyoto University | [Kyoto University Rare Materials Digital Archive](https://rmda.kulib.kyoto-u.ac.jp/) | [CC BY 4.0](licenses/data/CC-BY-4.0.txt) |
| Korean planisphere | Anonymous | David Rumsey Map Collection, Stanford Libraries | [Internet Archive](https://archive.org/details/dr_korean-celestial-and-zodiacal-constellation-chart-11806001) | [CC BY-NC-SA 3.0](licenses/data/CC-BY-NC-SA-3.0.txt) |
| Dürer charts | Albrecht Dürer | National Gallery of Art, Washington | [National Gallery of Art](https://www.nga.gov/) | [CC0 1.0](licenses/data/CC0-1.0.txt) |
| Bayer charts | Johann Bayer | ETH-Bibliothek Zürich | [e-rara](https://www.e-rara.ch/zut/content/titleinfo/77412) | [Public domain](licenses/data/PDM-1.0.txt) |
| Hevelius charts | Johannes Hevelius | ETH-Bibliothek Zürich | [e-rara](https://www.e-rara.ch/zut/content/titleinfo/133457) | [Public domain](licenses/data/PDM-1.0.txt) |
| IAU constellation charts | Roger Sinnott, Rick Fienberg, Alan MacRobert | IAU, Sky & Telescope | [IAU](https://iauarchive.eso.org/public/themes/constellations/) | [CC BY 4.0](licenses/data/CC-BY-4.0.txt) |

The Dürer charts and the IAU constellation charts are stored in [`data/charts/`](data/charts/). The others are loaded at runtime from the libraries that hold them; the project does not distribute their images.

Any reuse of the Suzhou planisphere must state the holding institution and any modification, under the [terms of Kyoto University](https://rmda.kulib.kyoto-u.ac.jp/reuse). The Korean planisphere may not be used commercially.

## Sky

The data for the stars, the asterisms, the constellations and the Milky Way are stored in [`data/sky/`](data/sky/).

| Data | Source | Author | License |
|---|---|---|---|
| Positions and magnitudes of the stars | [HYG database](https://codeberg.org/astronexus/hyg) | astronexus | [CC BY-SA 4.0](licenses/data/CC-BY-SA-4.0.txt) |
| Figures and determinative stars of the asterisms | [Stellarium](https://github.com/Stellarium/stellarium) | Sun Shuwei | [CC BY-SA 4.0](licenses/data/CC-BY-SA-4.0.txt) |
| Figures of the constellations | [Stellarium](https://github.com/Stellarium/stellarium) | Stellarium developers | [CC BY-SA 4.0](licenses/data/CC-BY-SA-4.0.txt) |
| Boundaries of the constellations | [Stellarium](https://github.com/Stellarium/stellarium) | [Pierre Barbier](https://pbarbier.com/constellations/) | [CC BY-SA 4.0](licenses/data/CC-BY-SA-4.0.txt) |
| Brightness of the Milky Way | [Gaia DR3](https://www.cosmos.esa.int/gaia) | ESA / Gaia / DPAC | [CC BY-NC 3.0 IGO](https://creativecommons.org/licenses/by-nc/3.0/igo/) |

The brightness map of the Milky Way, [`milky-way.webp`](data/sky/milky-way.webp), sums the stars fainter than magnitude 10, smoothed and with the background removed. It may not be used commercially. Precession follows the IAU 2006 model, after [Capitaine, Wallace & Chapront 2003](https://doi.org/10.1051/0004-6361:20031539).

## Sibling project

| Project | Purpose | Files | Copyright | License |
|---|---|---|---|---|
| [SubstellarAtlas](https://github.com/Higashimado/SubstellarAtlas) | Star names and their translations | [`xingguan.song.json`](data/sky/xingguan.song.json), [`constellations.iau.json`](data/sky/constellations.iau.json) | Higashimado | [CC BY-SA 4.0](licenses/data/CC-BY-SA-4.0.txt) |
| [SubstellarAtlas](https://github.com/Higashimado/SubstellarAtlas) | Brightness map of the Milky Way | [`milky-way.webp`](data/sky/milky-way.webp) | Higashimado | [CC BY-NC 3.0 IGO](https://creativecommons.org/licenses/by-nc/3.0/igo/) |
