# 云海地铁模型

`metro-car-kit.glb` 派生自 Innerscene Corp 的 [Metro train, 3-car set with interior](https://www.innerscene.com/tools/library/3d-parts/metro-train-3-car-set-with-interior-a00de0a2)，使用 [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) 许可。原作者和许可也写在 GLB 的 `asset.copyright` 字段中。

CLOUD ROADS 从原模型提取车头、车顶、玻璃、转向架、车轮、门扇、座椅和扶杆，调整坐标和配色，并用纯色材质替换原贴图。游戏用这些部件拼装任意有效编组，按配置生成侧墙和门洞。驾驶台和车头显示屏由游戏生成。

可从来源页面下载原始 GLB，然后在仓库根目录用 Python 3 重新生成模型。

```sh
python3 tools/metro/prepare-model.py /path/to/metro-train-3-car-set-with-interior.glb assets/metro/metro-car-kit.glb
```

原始 GLB SHA-256 为 `ea6e19474ad1fa84903569c3299440410457129d1aaac081c951b6f3342c852a`。
