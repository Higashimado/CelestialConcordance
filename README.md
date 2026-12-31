# <img src="img/mark.svg" alt="" width="40" style="vertical-align: text-bottom"> 经星图考 · Celestial Concordance

<p align="center">
  <img src="docs/demo/suzhou_zh-Hans.png" width="100%">
</p>

**网站链接 / Website**：<https://higashimado.github.io/CelestialConcordance/>

「**经星图考**」是基于 Allmaps 配准算法构建的历代星图与星空对照网站，现收录有东西星图共 146 幅，上起南宋苏州石刻《天文图》，中经丢勒、拜耳、赫维留诸家刻本与朝鲜盖图，下至现代 IAU 星座图。用户既可在阅览页中逐星比对星图与星空的离合，又可在工作台中循序体验配准与求解的过程。古图今算，两相参证，异同可考。

**Celestial Concordance** is a site for comparing star charts of many periods with the sky, built on the Allmaps georeferencing algorithms. It now holds 146 Eastern and Western charts, from the stone planisphere of Suzhou through the prints of Dürer, Bayer and Hevelius and a Korean planisphere to the modern constellation charts of the IAU. In the viewer, readers can compare a chart with the sky star by star, and in the workbench they can go through the process of georeferencing and solving one step by step. Old charts and modern computation are set side by side, each a check on the other, with their agreements and differences open to study.

## 图库

| 星图 | 幅数 | 机构 | 来源 | 许可 |
|---|---:|---|---|---|
| 苏州石刻天文图 | 1 | 京都大学理学研究科 | [京都大学贵重资料数字档案](https://rmda.kulib.kyoto-u.ac.jp/) | CC BY 4.0 |
| 朝鲜盖图星图 | 1 | David Rumsey Map Collection、Stanford Libraries | [互联网档案馆](https://archive.org/details/dr_korean-celestial-and-zodiacal-constellation-chart-11806001) | CC BY-NC-SA 3.0 |
| 丢勒星图 | 2 | National Gallery of Art, Washington | [National Gallery of Art](https://www.nga.gov/) | CC0 1.0 |
| 拜耳星图 | 51 | ETH-Bibliothek Zürich | [e-rara](https://www.e-rara.ch/zut/content/titleinfo/77412) | 公有领域 |
| 赫维留星图 | 2 | ETH-Bibliothek Zürich | [e-rara](https://www.e-rara.ch/zut/content/titleinfo/133457) | 公有领域 |
| IAU 星座图 | 89 | IAU、Sky & Telescope | [IAU](https://iauarchive.eso.org/public/themes/constellations/) | CC BY 4.0 |

## 运行

本站为静态站点，无构建步骤，本地预览需有 [Node.js](https://nodejs.org/)，克隆源码后在根目录执行：

```bash
node tools/static-server.mjs
```

随后，在浏览器打开 <http://localhost:8103>，检查是否正常显示即可。

## 目录

- [`index.html`](index.html)、[`js/`](js/)、[`css/`](css/)、[`img/`](img/)：阅览页与两页共用的程序、样式、站标
- [`studio/`](studio/)：工作台
- [`vendor/`](vendor/)：外部库
- [`data/`](data/)：星图目录与图像、控制点、恒星与星官数据、多语言
- [`licenses/`](licenses/)：许可全文
- [`tools/static-server.mjs`](tools/static-server.mjs)：本地预览

## 致谢与许可

本项目自有代码以 [**GNU General Public License v3.0**](LICENSE) 发布。第三方代码、星图、数据与字体遵循各自的许可，其中朝鲜盖图星图与银河数据不得商用，署名详见 [`ATTRIBUTION.md`](ATTRIBUTION.md)．

| 用途 | 组件（版本） | 作者或来源 | 许可 |
|---|---|---|---|
| 地图引擎 | [OpenLayers](https://openlayers.org/) 10.10.0 | OpenLayers Contributors | BSD-2-Clause |
| 配准变换 | [Allmaps](https://allmaps.org/) 1.0.0-beta | Bert Spaan、Manuel Claeys Bouuaert | MIT |
| 投影换算 | [proj4js](https://github.com/proj4js/proj4js) 2.22.0 | proj4js 贡献者 | MIT |
| 矩阵运算 | [ml-matrix](https://github.com/mljs/matrix) 6.15.0 | Michaël Zasso | MIT |
| 空间索引 | [RBush](https://github.com/mourner/rbush) 4.0.1 | Volodymyr Agafonkin | MIT |
| 数据校验 | [zod](https://zod.dev/) 4.3.6 | Colin McDonnell | MIT |
| 恒星数据 | [HYG 星表](https://codeberg.org/astronexus/hyg) v4.4 | astronexus | CC BY-SA 4.0 |
| 星官数据 | [Stellarium](https://github.com/Stellarium/stellarium) | 孙殳玮 | CC BY-SA 4.0 |
| 星座数据 | [Stellarium](https://github.com/Stellarium/stellarium) | Stellarium 开发者、Pierre Barbier | CC BY-SA 4.0 |
| 银河数据 | [Gaia DR3](https://www.cosmos.esa.int/gaia) | ESA / Gaia / DPAC | CC BY-NC 3.0 IGO |
| 星名数据 | [SubstellarAtlas](https://github.com/Higashimado/SubstellarAtlas) | Higashimado | CC BY-SA 4.0 |
| 西文字体 | [STIX Two Text](https://github.com/stipub/stixfonts) | The STIX Fonts Project Authors | OFL |
| CJK 字体 | [Noto Serif](https://fonts.google.com/noto) SC · HK · JP | Adobe | OFL |

---

## Charts

| Chart | Number | Institution | Source | License |
|---|---:|---|---|---|
| Suzhou planisphere | 1 | Graduate School of Science, Kyoto University | [Kyoto University Rare Materials Digital Archive](https://rmda.kulib.kyoto-u.ac.jp/) | CC BY 4.0 |
| Korean planisphere | 1 | David Rumsey Map Collection, Stanford Libraries | [Internet Archive](https://archive.org/details/dr_korean-celestial-and-zodiacal-constellation-chart-11806001) | CC BY-NC-SA 3.0 |
| Dürer charts | 2 | National Gallery of Art, Washington | [National Gallery of Art](https://www.nga.gov/) | CC0 1.0 |
| Bayer charts | 51 | ETH-Bibliothek Zürich | [e-rara](https://www.e-rara.ch/zut/content/titleinfo/77412) | Public domain |
| Hevelius charts | 2 | ETH-Bibliothek Zürich | [e-rara](https://www.e-rara.ch/zut/content/titleinfo/133457) | Public domain |
| IAU constellation charts | 89 | IAU, Sky & Telescope | [IAU](https://iauarchive.eso.org/public/themes/constellations/) | CC BY 4.0 |

## Running locally

The site is static and has no build step. A local preview needs [Node.js](https://nodejs.org/). After cloning the repository, run this in its root directory:

```bash
node tools/static-server.mjs
```

Then open <http://localhost:8103> in a browser and check that the site displays correctly.

## Layout

- [`index.html`](index.html), [`js/`](js/), [`css/`](css/), [`img/`](img/): the viewer, and the code, styles and mark both pages share
- [`studio/`](studio/): the workbench
- [`vendor/`](vendor/): third-party libraries
- [`data/`](data/): the chart library and its images, control points, star and asterism data, and localization
- [`licenses/`](licenses/): full license texts
- [`tools/static-server.mjs`](tools/static-server.mjs): the local preview server

## Credits and license

The project's own code is released under the [**GNU General Public License v3.0**](LICENSE). Third-party code, charts, data and fonts keep their own licenses. The Korean planisphere and the Milky Way data may not be used commercially. The full attributions are in [`ATTRIBUTION.md`](ATTRIBUTION.md).

| Purpose | Component (version) | Author or source | License |
|---|---|---|---|
| Map engine | [OpenLayers](https://openlayers.org/) 10.10.0 | OpenLayers Contributors | BSD-2-Clause |
| Georeferencing | [Allmaps](https://allmaps.org/) 1.0.0-beta | Bert Spaan, Manuel Claeys Bouuaert | MIT |
| Projection conversion | [proj4js](https://github.com/proj4js/proj4js) 2.22.0 | proj4js contributors | MIT |
| Matrix computation | [ml-matrix](https://github.com/mljs/matrix) 6.15.0 | Michaël Zasso | MIT |
| Spatial index | [RBush](https://github.com/mourner/rbush) 4.0.1 | Volodymyr Agafonkin | MIT |
| Data validation | [zod](https://zod.dev/) 4.3.6 | Colin McDonnell | MIT |
| Star data | [HYG database](https://codeberg.org/astronexus/hyg) v4.4 | astronexus | CC BY-SA 4.0 |
| Asterism data | [Stellarium](https://github.com/Stellarium/stellarium) | Sun Shuwei | CC BY-SA 4.0 |
| Constellation data | [Stellarium](https://github.com/Stellarium/stellarium) | Stellarium developers, Pierre Barbier | CC BY-SA 4.0 |
| Milky Way data | [Gaia DR3](https://www.cosmos.esa.int/gaia) | ESA / Gaia / DPAC | CC BY-NC 3.0 IGO |
| Star name data | [SubstellarAtlas](https://github.com/Higashimado/SubstellarAtlas) | Higashimado | CC BY-SA 4.0 |
| Latin font | [STIX Two Text](https://github.com/stipub/stixfonts) | The STIX Fonts Project Authors | OFL |
| CJK fonts | [Noto Serif](https://fonts.google.com/noto) SC · HK · JP | Adobe | OFL |
