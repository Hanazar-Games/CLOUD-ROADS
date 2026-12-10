# 云海地铁模型

`metro-car-kit.glb` 派生自 Innerscene Corp 的 [Metro train, 3-car set with interior](https://www.innerscene.com/tools/library/3d-parts/metro-train-3-car-set-with-interior-a00de0a2)，使用 [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) 许可。原作者和许可也写在 GLB 的 `asset.copyright` 字段中。

CLOUD ROADS 从原模型提取车头、车顶、玻璃、转向架、车轮、门扇、座椅和扶杆，调整坐标和配色，并用纯色材质替换原贴图。游戏用这些部件拼装任意有效编组，按配置生成侧墙和门洞。2010 现代型使用程序生成的圆润短车头，驾驶台和车头显示屏也由游戏生成。

可从来源页面下载原始 GLB，然后在仓库根目录用 Python 3 重新生成模型。

```sh
python3 tools/metro/prepare-model.py /path/to/metro-train-3-car-set-with-interior.glb assets/metro/metro-car-kit.glb
```

原始 GLB SHA-256 为 `ea6e19474ad1fa84903569c3299440410457129d1aaac081c951b6f3342c852a`。

## 复古红白型与流线快车型

`vintage-cab.glb` 取自 vinish.dev 的 [Vintage Subway Car](https://vinish.dev/free-3d-models/subway-trains#:~:text=Vintage%20Subway%20Car)。`express-cab.glb` 取自 vinish.dev 的 [Express Metro Car](https://vinish.dev/free-3d-models/subway-trains#:~:text=Express%20Metro%20Car)。两者均采用 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。CLOUD ROADS 裁切原模型的车头和车顶截面，转换坐标并重新配色，再与可调车厢、滑动门和座舱拼装。

1990 复古型增加程序生成的铆钉、窗框和机械速度表。2030 超流线型保留来源模型的车顶截面，车鼻替换为程序生成的 2.4 m 收束曲面，增加曲面风挡、包边、贯穿灯带、裙板与整流罩。年份为游戏内设计分类，不代表来源模型的真实生产年代。

```sh
python3 tools/metro/prepare-fleet.py vintage /path/to/vintage-subway-car.glb assets/metro/vintage-cab.glb
python3 tools/metro/prepare-fleet.py express /path/to/express-metro-car.glb assets/metro/express-cab.glb
```

Vintage Subway Car 原始 GLB SHA-256 为 `51ec0b3b081caedd5dea47f9522cc62170f2323a3042e219ff60a405ac2ca60a`。Express Metro Car 原始 GLB SHA-256 为 `92b54cd5220c29e2ce3ac043bf7c747a9d52cd7246eb8b1fa481828aadd918bb`。

## 其他车型

航港通勤型与高原观景型复用标准车的 CC0 部件，使用游戏内构建的窗高、内饰和涂装。五款货运机车及十类货车由游戏几何生成。

城市快起型和市域快线型也复用标准车的 CC0 部件，分别使用程序生成的短车鼻和渐缩车头。两款新车沿用机场的现代型和快车型站台。

## 车站部件

`station-kit.glb` 提取自 Innerscene Corp 的「Side-platform metro station with third rail and tunnel portals」原始 GLB，原文件内 `asset.copyright` 标明 CC0 1.0。保留原始作者和许可，提取长椅、金属支架、花岗岩站台面、站台边缘、盲道和搪瓷墙板，统一为可按站台长度重复生成的部件。原始文件 SHA-256 为 `f4ae8dfc72045eaad505cb3000e18469bdbcd49598f4095a80b28460863bf8df`。

```sh
python3 tools/metro/prepare-station.py /path/to/side-platform-metro-station-with-third-rail-and-tunnel-porta.glb assets/metro/station-kit.glb
```

部件包约 9 KB，使用纯色 PBR 材质，不携带原文件的 2048² 纯色贴图。站台附加座椅、分缝、盲道凸点、灯带、垃圾箱和地面站挡风玻璃；入口和坡道前保留通道。加载失败时仍可使用原有站台和出入口。
