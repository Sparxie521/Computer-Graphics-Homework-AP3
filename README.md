# AP3 · 光照与纹理场景：庭院光影

> 截图查看：用 Markdown 预览打开本文件，或双击同目录的 `README.html` 在浏览器中查看全部截图。

计算机图形学课程作业 AP3 完整实现。原生 **WebGL 2.0**（GLSL ES 3.00）+ JavaScript，
使用教材《Interactive Computer Graphics》（Angel & Shreiner，8E）配套的 `Common/` 库
（`MV.js` / `flatten.js` / `initShaders.js`），**未使用 Three.js**，无构建步骤，
任意静态服务器即可运行。

场景是一个午后庭院：石板地面、两面石墙 + 一段矮墙、金球、木箱、陶瓶、铜环、
玻璃球、壁灯与石凳。光照由**方向光（太阳）+ 点光源（壁灯）**组成，地面接收阴影。

技术重点：**手写 Phong 三分量着色器**（环境 / 漫反射 / 镜面独立开关）、
**位图纹理 + 切线空间法线贴图**、**立方体环境贴图反射（天空盒与反射探针分开）**、
**两遍阴影贴图（方向光 2D 阴影 + 点光源立方体阴影）**、
**颜色编码拾取 + 描边高亮 + 面板联动**；扩展实现 Blinn–Phong / Toon 分屏对比。

![全景](screenshots/s1-overview.png)

*默认机位（`?view=overview`）：左侧参数面板 + 场景。右侧青边是默认选中的金球。*

无面板版本（演示 / 录屏用）：

![无面板全景](screenshots/s2-overview-clean.png)

---

## 一、场景与光源

### 1.1 场景布局（俯视）

```
                        后墙 (z = -8.9, 高 5.2)
        ┌───────────────┬──────────────────────────┐
        │               │        [石凳 / 墙影]       │
  左墙  │  [金球+球座]  │                          │
 (x=-8.9│               │        [木箱]            │
  高3.2)│        [陶瓶] │                          │
        │  [铜环+环座]  │  [玻璃球]     [石凳]     │
        │   [壁灯]      │                          │
        └───────────────┴──────────────────────────┘
                        右矮墙 (x = 8.9, 高 1.3)
```

物体清单（17 个，参数集中在 `js/config.js` 的 `objects` 数组）：

| # | 物体 | 几何 | 材质 | 说明 |
|---|---|---|---|---|
| 1 | 地面 | 18×18 平面 | `floor` + 石板纹理 | 接收阴影；不参与拾取（点击地面 = 取消选中） |
| 2 | 后墙 | 立方体 18×5.2×0.45 | `wall` + 石墙纹理 | 接收/投射阴影 |
| 3 | 左墙 | 立方体 0.45×3.2×18 | `wall` | 低墙，给画面留出天空 |
| 4 | 金球 | 单位球 ×1.05 | `gold`（metal=1, refl=0.66） | **高反射物体**，环境贴图主要展示对象 |
| 5 | 球座 | 立方体 1.9×0.55×1.9 | `stone` | |
| 6 | 木箱 | 单位盒 ×1.5，绕 Y 转 22° | `crate` + 木箱纹理 + 法线贴图 | **E1 法线贴图**对象 |
| 7 | 陶瓶 | 旋转曲面（`Geom.vase`） | `vase`（高光 190） | 高光/Toon 演示 |
| 8 | 瓶座 | 立方体 1.05×0.26×1.05 | `stone` | |
| 9 | 铜环 | 圆环 R=0.82, r=0.24 | `brass`（metal=0.85） | 反射 + 高光 |
| 10 | 环座 | 立方体 1.7×0.42×1.7 | `stone` | |
| 11 | 玻璃球 | 单位球 ×0.72 | `glass`（opacity=0.5） | **E2 透明物体**，走 `blend` |
| 12 | 灯杆 | 圆柱 r=0.06, h=3.0 | `metal` | |
| 13 | 灯座 | 圆柱 r=0.28, h=0.12 | `metal` | |
| 14 | 灯臂 | 圆柱 r=0.045, h=0.9，绕 Z −90° | `metal` | |
| 15 | 灯泡 | 单位球 ×0.17 | `bulb`（emissive） | 点光源位置的可视化 |
| 16 | 右矮墙 | 立方体 0.45×1.3×18 | `wall` | 围合感 |
| 17 | 石凳 | 立方体 1.9×0.46×0.7 | `stone` | 填充右侧空间、增加投影 |

### 1.2 两种光源

| 光源 | 参数 | 说明 |
|---|---|---|
| 方向光（太阳） | `sunAz=-58°`, `sunEl=45°`，暖白色，强度 1.15 | 平行光，无位置；为阴影相机沿该方向把"光源"放在 center + dir·30 处 |
| 点光源（壁灯） | 位置 `(-5.70, 2.78, 1.40)`，暖橙色，强度 3.0 | 距离衰减 `1/(1 + 0.14d + 0.07d²)`；灯泡为自发光小球 |
| 环境光 | 颜色 `(0.46, 0.55, 0.68)`，强度 0.42（面板 `k_a` 可调） | 模拟天空/地面反弹，不受阴影影响 |

---

## 二、手写 Phong 着色器与三个分量

### 2.1 公式

```
C = 环境光 + Σ（漫反射 + 镜面）· 阴影因子

C = k_a · I_a · k_d
  + Σ_i [ I_i · k_d · max(0, N·L_i) + I_i · k_s · spec_i ] · S_i

i ∈ {太阳（方向光）, 壁灯（点光）}
```

- 环境光：与法线/光源无关，只有颜色，因此**不会被阴影遮挡**；
- 漫反射：Lambert 项 `max(0, N·L)`；
- 镜面：Phong 用反射向量 `R = reflect(-L, N)` 与视线 `V` 的点积，取 `n` 次幂；
  Blinn–Phong 改用半程向量 `H = normalize(L+V)`；
- `S_i` 为对应光源的阴影因子（0 = 全阴影，1 = 全亮）。

### 2.2 uniform 暴露

| uniform | 含义 | 面板控件 |
|---|---|---|
| `uAmbientStrength` | 环境光强度 `k_a` | 「环境光强度」滑条 0–1 |
| `uDiffuseColor` | 漫反射颜色 `k_d` | 材质面板颜色选择器（随拾取切换物体） |
| `uBaseMap` / `uUseTex` | 纹理采样与开关 | 有纹理的物体自动启用 |
| `uSpecular` | 镜面强度 `k_s` | 「镜面强度」滑条 0–1 |
| `uShininess` | 高光指数 `n` | 「高光指数」滑条 1–256 |
| `uCompAmbient` / `uCompDiffuse` / `uCompSpecular` | 三分量开关（0/1） | 三个 checkbox，或键盘 `1/2/3` |
| `uReflectivity` / `uMetal` | 环境反射率 / 金属色调 | 「环境反射率」滑条 |
| `uNormalStrength` | 法线贴图强度 | 「法线强度」滑条 |
| `uOpacity` | 不透明度 | 「不透明度」滑条（实时改变透明分类） |
| `uShadingMode` | 0 Phong / 1 Blinn / 2 Toon | 着色模型单选 |
| `uToonSteps` | Toon 色阶数（默认 4） | 固定 |

> 环境贴图反射属于"镜面反射"的延伸，因此**随「镜面」开关一起关闭**——
> 只开环境/漫反射时金球不会出现反射，这样四张对比图才是干净的 Phong 分量对比。

### 2.3 四种组合截图

四张图使用**同一机位、同一时刻、同一场景**，只切换 `uComp*`：

| 只开环境光 `comp=100` | 只开漫反射 `comp=010` |
|---|---|
| ![只开环境](screenshots/s3-comp-ambient.png) | ![只开漫反射](screenshots/s4-comp-diffuse.png) |

| 只开镜面 `comp=001` | 全开 `comp=111` |
|---|---|
| ![只开镜面](screenshots/s5-comp-specular.png) | ![全开](screenshots/s6-comp-all.png) |

观察要点：

- **只开环境**：物体只剩"颜色"，没有明暗方向，也没有阴影；金球几乎全黑
  （金属的漫反射被刻意压低，见 5.2）。
- **只开漫反射**：明暗关系完整、有阴影，但没有高光，材质显得"哑光"。
- **只开镜面**：大部分表面为黑，只有光源反射与金球/铜环/玻璃的环境反射可见，
  方便理解"镜面项只出现在反射方向附近"。
- **全开**：三者叠加，得到最终画面。

键盘 `1 / 2 / 3` 切换三个分量，`0` 恢复全开。

---

## 三、纹理与 UV

### 3.1 三张位图纹理

| 纹理 | 使用对象 | 文件 | 生成方式 |
|---|---|---|---|
| 石板地面 | 地面 | `textures/floor_stone.png` 1024² | 4×4 石板、灰缝、倒角、可平铺噪声 |
| 石墙 | 后墙 / 左墙 / 右矮墙 / 石座 | `textures/wall_stone.png` 1024² | 4 行错缝砌块、灰缝、风化 |
| 木箱 | 木箱 | `textures/crate_wood.png` 512² | 木板 + 加固框 + 斜撑 + 铁角板 + 铆钉 |
| 法线贴图 | 木箱（E1） | `textures/crate_normal.png` 512² | 由高度场 `numpy.gradient` 求梯度生成 |

所有纹理均由 `tools/gen_textures.py` 程序化生成（无外部图片素材，无版权问题）。

木箱的位图纹理 + 法线贴图效果：

![木箱纹理](screenshots/s9-texture-crate.png)

### 3.2 上传与采样流程

```
Image ──▶ gl.texImage2D(…, img) ──▶ WebGLTexture（mipmap + 各向异性）
                                        │
geometry.js 每个顶点给出 (u,v) ──▶ aTexCoord ──▶ 顶点着色器 vUV
                                        │
                         片元着色器 texture(uBaseMap, vUV) ──▶ base.rgb
                                        │
                         base.rgb * uDiffuseColor = k_d ──▶ Phong 光照
```

**UV 展开示意**（木箱六个面共用一张 512×512 木箱图，每个面顶点给出 (0,0)(1,0)(1,1)(0,1)）：

![木箱 UV 展开](screenshots/uv-unwrap.png)

> **上下颠倒问题**：位图文件第 0 行在最上面，而纹理坐标原点在左下角。
> 本项目的 2D 纹理统一在 `js/textures.js` 中设置
> `gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)`，使 `v=1` 对应图像顶部；
> 用完立刻复位（这是全局状态）。球体/立方体的 `v` 方向都按"向上"约定生成。
>
> 立方体环境贴图则**不翻转**（`FLIP_Y=false`），因为六个面按 OpenGL 立方体贴图
> 的面约定逐像素生成，翻转反而会使天空上下颠倒。

平板地面是 `uvScale=[7,7]` 的重复平铺，木箱是 `[1,1]`；平铺倍数是每个物体的
uniform `uUVScale`，片元里 `vUV = aTexCoord * uUVScale`。

打开面板「UV 调试」后，片元直接输出 `vec4(fract(vUV), 0, 1)`（u→红，v→绿），
可以清楚看到地面/墙面重复了多少次、木箱每个面的 UV 方向：

![UV 调试](screenshots/s18-uv-debug.png)

### 3.3 法线贴图（E1）

1. 生成木箱纹理时同时维护一张**高度图**（木板微凸、手刨木纹、加固框、铁角板）；
2. 对高度场求梯度：`n = normalize(-dh/du, -dh/dv, 1)`，编码成 RGB = `n*0.5+0.5`；
3. `geometry.js` 为每个顶点生成沿 +u 的切线 `aTangent`；
4. 片元中重建切线空间：

```glsl
vec3 T = normalize(vTangentW - N * dot(N, vTangentW));
vec3 B = cross(N, T);                 // 本项目立方体 TBN 为右手系
vec3 nTex = texture(uNormalMap, vUV).xyz * 2.0 - 1.0;
nTex.xy *= uNormalStrength;
N = normalize(T * nTex.x + B * nTex.y + N * nTex.z);
```

对比（同一机位，面板「法线强度」0 vs 1.0）：

| 关闭法线贴图 | 开启（强度 1.0） |
|---|---|
| ![法线关](screenshots/s10-normal-off.png) | ![法线开](screenshots/s11-normal-on.png) |

可以看到木箱顶面木板出现凹凸起伏、正面板缝和斜撑边缘的高低变化；
没有法线贴图时这些面是平的。

---

## 四、着色模型扩展：Blinn–Phong 与 Toon

- **Phong**：`spec = pow(max(dot(reflect(-L,N), V), 0), n)`；
- **Blinn–Phong**：`H = normalize(L + V)`，`spec = pow(max(dot(N,H),0), n)`；
  高光更宽、更柔和，掠射角下更稳定；
- **Toon**：把方向光的 `N·L` 量化成 4 级色阶，镜面项用阈值二值化；

面板单选或键盘 `P` 循环切换。按 `空格` 开启**左右分屏对比**：
用 `gl.scissor` 把画布分成左右两半，左半固定 Phong，右半为当前选择的
Blinn–Phong 或 Toon，两侧共用同一套阴影 / 环境贴图，只切换 `uShadingMode`。

![Phong / Toon 分屏](screenshots/s16-split-toon.png)

*左 Phong（平滑渐变），右 Toon（色阶化轮廓）。*

![Toon 陶瓶](screenshots/s17-toon.png)

点光源在 Toon 模式下保持平滑（不做色阶量化），否则大面积地面会出现
以灯为中心的同心色带；方向光的色阶化才是 Toon 的主要观感来源。

---

## 五、环境贴图

### 5.1 两张立方体贴图：天空盒与反射探针分开

| 贴图 | 文件 | 用途 |
|---|---|---|
| 天空盒 `env_*` | `textures/env_{px,nx,py,ny,pz,nz}.png` | 画面背景（sky program），干净的天空 + 太阳 + 远处地面 |
| 反射探针 `probe_*` | `textures/probe_*` | 材质反射（main program 的 `uEnvMap`），在天空基础上加了一圈暖色石墙和地面 |

为什么分开：如果反射只用纯天空，金球会反射出一片暗蓝色，看起来像肥皂泡；
如果把带墙的探针直接当天空盒，抬头会看到一圈不合逻辑的"远处墙"。分成两张后，
天空盒负责背景，探针负责金属/玻璃的反射，两者各司其职。

两张贴图都由**方向函数逐像素生成**（`tools/gen_textures.py`），因此六个面之间
天然无缝：对每个像素先构造单位方向 `d`，再按 `d` 求天空渐变、太阳盘、云、
地面、探针的墙带，而不是拼接六张独立的照片。

### 5.2 反射计算

```glsl
vec3 V = normalize(uCameraPos - vPosW);
vec3 R = reflect(-V, N);
vec3 env = texture(uEnvMap, R).rgb;
float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0);
vec3 envTint = mix(vec3(1.0), uDiffuseColor, uMetal * 0.65);
color = mix(color, env * envTint * 1.05,
            clamp(uReflectivity * (0.55 + 0.45 * fres), 0.0, 0.92) * uCompSpecular);
```

- **金属**（`uMetal=1`）：漫反射 `k_d` 被压到 40%，环境反射乘以自身颜色（金/铜色调）；
- **非金属**：反射率低，主要是漫反射 + 高光；
- **菲涅尔**：视线越掠射，反射越强；
- 环境反射乘 `uCompSpecular`，与"镜面"开关联动。

金球的"开启 / 关闭环境反射"对比（`uReflectivity=0.66` vs `0`）：

| 环境反射开 | 环境反射关 |
|---|---|
| ![环境反射开](screenshots/s7-envmap-on.png) | ![环境反射关](screenshots/s8-envmap-off.png) |

### 5.3 玻璃球（E2）

玻璃球在片元里走单独分支：`refract(-V, N, 0.74)` 采样探针得到折射色，
再与反射色按菲涅尔混合，并用 `alpha = uOpacity + fres*0.45` 做透明混合；
关闭镜面分量时只保留很淡的透射色。渲染时放在不透明物体之后，
`blendFunc(SRC_ALPHA, ONE_MINUS_SRC_ALPHA)`、`depthMask(false)`。

![玻璃球](screenshots/s20-glass.png)

---

## 六、阴影贴图

### 6.1 两遍渲染

```
第一遍（光源视角）                         第二遍（相机视角）
┌──────────────────────────┐             ┌─────────────────────────────┐
│ 绑定阴影 FBO             │             │ 正常绘制场景（main program）│
│ viewport = 阴影贴图分辨率│             │ 片元中把世界坐标投影到光源  │
│ 清空颜色 + 深度          │             │ 空间，得到 (s,t,depth)      │
│ 对每个投影体：           │             │ 用 depth 与阴影贴图比较     │
│   gl_Position =          │  深度纹理   │ 3×3 PCF → 阴影因子 0..1     │
│   uLightVP * uModel * P  │ ─────────▶ │ 乘到方向光的漫反射/镜面上   │
│ 深度写入深度纹理         │             │ 环境光不乘阴影（保持暗部）  │
└──────────────────────────┘             └─────────────────────────────┘
```

### 6.2 方向光阴影（必做）

- 创建 `DEPTH_COMPONENT24` 深度纹理 + 一张 `RGBA8` 颜色附件（颜色附件只用于
  右下角调试小窗显示 `gl_FragCoord.z`，不参与阴影比较）；
- 深度纹理设置 `TEXTURE_COMPARE_MODE = COMPARE_REF_TO_TEXTURE`、
  `COMPARE_FUNC = LEQUAL`，片元用 `sampler2DShadow` 采样，硬件完成比较；
- 正交阴影相机：`ortho(-e, e, -e, e, 0.5, 60)`，`e` 即面板「阴影相机范围」；
  光源放在 `center + sunDir * 30`；
- PCF：3×3 次采样，`uShadowRadius` 控制采样间距；
- 偏移：`bias`（深度偏移）+ `normalOffset`（沿法线抬起采样点），两者共同抑制自阴影；
- 面板可调：**分辨率 512/1024/2048、阴影相机范围、bias、PCF 间距、法线偏移**，
  并可勾选「显示方向光阴影贴图」在右下角看到深度图。

干净阴影（2048²、bias 0.0022、PCF 1.5、法线偏移 0.035）：

![干净阴影](screenshots/s12-shadow-clean.png)

**自阴影条纹（acne）**：把 bias 和法线偏移都调到 0、分辨率 1024、PCF 0.5，
物体表面会出现明显的条纹（陶瓶、瓶座、木箱尤其明显）：

![阴影 acne](screenshots/s13-shadow-acne.png)

**阴影脱离（peter-panning）**：把 bias 调大到 0.05，深度比较的偏移量超过了
物体与接收面之间的距离，接触阴影消失、投影与物体分离：

![阴影脱离](screenshots/s14-shadow-bias.png)

> 参数取值：bias 0 → 自阴影条纹；bias 0.0022 左右 → 干净；bias 0.05 → 阴影脱离。
> 分辨率越低、PCF 越小，阴影边缘锯齿越明显；范围越小，越容易看到阴影被裁切。

### 6.3 点光源立方体阴影（E2）

点光源没有单一的投影方向，因此用**立方体深度贴图**：从灯的位置向 6 个方向各渲染
一遍 90° 透视深度，得到 6 个面的深度。片元中：

1. `d = worldPos - lightPos`，`dist = |d|`，`dir = d/dist`；
2. 立方体贴图按最大分量选面，设 `m = max(|dir.x|, |dir.y|, |dir.z|)`，
   面内视图深度 `vd = dist * m`；
3. 用与渲染时相同的透视公式把 `vd` 转为窗口深度：

```glsl
float ndc = (2.0*far*near - (far+near)*vd) / ((far-near)*vd);
float ref = ndc * 0.5 + 0.5 - uPointBias;
float lit = texture(uPointShadowMap, vec4(dir, ref));   // samplerCubeShadow
```

只开点光源（关闭太阳、环境光降到 0.04）时，可以看到所有物体背离灯的一侧被阴影覆盖，
陶瓶、金球、木箱的影子从灯的位置向外辐射：

![点光源阴影](screenshots/s19-point-shadow.png)

> 实现细节：在 ANGLE（D3D11）上，用 `gl.framebufferTextureLayer` 把立方体贴图的
> 某一面挂到深度附件会得到 `FRAMEBUFFER_INCOMPLETE_MISSING_ATTACHMENT`；
> 改用 `gl.framebufferTexture2D(..., gl.TEXTURE_CUBE_MAP_POSITIVE_X + face, tex, 0)`
> 挂面后 FBO 才完整。代码里对这一点有注释。

---

## 七、拾取与高亮

采用**颜色编码拾取**（教材 3.9 的 picking 思路），不需要在 CPU 上做射线求交：

1. 创建一个离屏 FBO：`RGBA8` 颜色纹理 + 深度 renderbuffer；
2. 点击时把每个可拾取物体用纯色再画一遍（`js/picking.js`）：
   `id` 编码进 RGB（id 从 1 开始，0 表示背景）；
3. `gl.readPixels` 读回点击像素的 1×1 颜色，反解出 id；
4. 选中物体：
   - 不透明闭合网格：沿法线外扩的**背面外壳**描边（`gl.cullFace(FRONT)`），
     外壳只在轮廓外可见；
   - 透明物体：外壳会透过玻璃显示，因此在片元里改用青色叠加高亮；
5. 面板立即切换到该物体的材质参数（颜色 / k_s / n / 反射率 / 法线强度 / 不透明度）。

```js
var buf = new Uint8Array(4);
gl.readPixels(px, height - 1 - py, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, buf);
var id = buf[0] + (buf[1] << 8) + (buf[2] << 16);
```

操作：**点击物体**拾取并高亮，点击地面 / 空白取消选中（`Esc` 也可取消），
拖拽仍用于旋转视角（按下到抬起位移小于 4 像素才判定为点击）。

![拾取木箱](screenshots/s15-picking.png)

*点击木箱后：青边描边、面板标题变为「材质：木箱」、状态栏显示「选中 木箱」，参数全部切换。*

---

## 八、交互说明

| 操作 | 效果 |
|---|---|
| **点击物体** | 拾取并高亮，材质面板切换；点击地面/空白取消 |
| **左键拖拽** | 环绕观察目标旋转视角（az / el） |
| **滚轮** | 指数推拉，距离 4.5–34 |
| **1 / 2 / 3** | 切换环境 / 漫反射 / 镜面分量 |
| **0** | 三个分量全开 |
| **P** | 着色模型循环：Phong → Blinn–Phong → Toon |
| **空格** | 左右分屏对比（Phong vs Blinn/Toon） |
| **S** | 方向光阴影开关 |
| **M** | 显示 / 隐藏方向光阴影贴图小窗 |
| **R** | 重置视角与全部参数 |
| **Esc** | 取消选中 |
| 面板「场景与视角」 | 8 个预设机位：全景 / 静物 / 金球 / 木箱 / 陶瓶 / 玻璃球 / 灯光 / 俯视 |
| 面板「光源」 | 太阳方位角、高度角、强度、颜色；点光强度、颜色 |
| 面板「材质」 | 选中物体的漫反射颜色、镜面强度、高光指数、环境反射率、法线强度、不透明度 |
| 面板「阴影」 | 方向光/点光开关、分辨率、范围、bias、PCF、法线偏移、阴影贴图小窗 |

### URL 参数（截图 / 演示复现）

| 参数 | 说明 |
|---|---|
| `shot=1` | 开启 `preserveDrawingBuffer`（截图用） |
| `ui=0` / `hud=0` | 隐藏参数面板 / 状态栏 |
| `view=overview\|still\|gold\|crate\|vase\|glass\|lamp\|shadow` | 预设机位 |
| `cam=az,el,dist`、`target=x,y,z` | 自定义机位 |
| `comp=111` | 三分量开关（环境/漫反射/镜面） |
| `amb=0.42` | 环境光强度 |
| `shade=phong\|blinn\|toon\|split` | 着色模型；`split` = Phong vs Blinn 分屏 |
| `split=1` | 与 `shade=toon` 组合得到 Phong vs Toon 分屏 |
| `sel=4` / `sel=none` | 初始选中物体 id / 不选中 |
| `mat=4` | 指定被覆盖材质的物体 id（配合 `refl` / `normal`） |
| `refl=0`、`normal=1.0` | 覆盖该物体的反射率 / 法线强度 |
| `sun=-58,45,1.15` | 太阳方位、高度、强度 |
| `point=3` | 点光强度 |
| `shadow=0`、`pshadow=0` | 关闭方向光 / 点光阴影 |
| `map=512\|1024\|2048` | 阴影贴图分辨率 |
| `extent=12.5`、`bias=0.0022`、`pcf=1.5`、`noffset=0.035` | 阴影相机范围 / 深度偏移 / PCF / 法线偏移 |
| `inset=1` | 显示阴影贴图小窗 |
| `uv=1` | UV 调试视图 |

---

## 九、代码结构

```
ap3-lighting-scene/
├── index.html              # 页面骨架 + 参数面板 + 7 组 GLSL ES 3.00 着色器
├── css/style.css
├── js/
│   ├── config.js           # 光源 / 材质 / 物体清单 / 阴影参数（集中配置）
│   ├── geometry.js         # 平面、单位立方体、球、圆环、旋转曲面（花瓶/灯杆）
│   ├── textures.js         # 2D 纹理（FLIP_Y）与立方体纹理加载
│   ├── scene.js            # 物体 → 模型矩阵 / 法线矩阵 / 材质副本
│   ├── camera.js           # 球坐标环绕相机 + 预设机位
│   ├── shadow.js           # 方向光 FBO、点光立方体 FBO、光源矩阵
│   ├── picking.js          # 颜色编码拾取 FBO + readPixels
│   ├── interaction.js      # 指针拖拽 / 滚轮 / 键盘 / 点击判定
│   ├── ui.js               # 面板 ↔ state / 材质双向同步
│   └── main.js             # GL 初始化、渲染通道、draw call、循环、URL 参数
├── Common/                 # 教材 8E 配套库（MV.js / flatten.js / initShaders.js / utility.js）
├── textures/               # 程序化生成的地面/墙面/木箱/法线/天空盒/反射探针
├── screenshots/            # README 截图 + UV 展开示意
└── tools/gen_textures.py   # 全部位图素材的生成脚本（已生成，正常使用无需运行）
```

着色器分组（均在 `index.html` 内以 `<script type="x-shader/...">` 内嵌）：

| 程序 | 用途 |
|---|---|
| `vmain/fmain` | Phong / Blinn / Toon 主着色：纹理、法线、两颗灯、两种阴影、环境反射、玻璃、UV 调试 |
| `vdepth/fdepth` | 阴影第一遍：只输出位置；颜色附件写 `gl_FragCoord.z` 供调试小窗显示 |
| `vpick/fpick` | 拾取：纯色 id |
| `vsky/fsky` | 天空盒：采样天空 cube map |
| `vquad/fquad` | 屏幕四边形：阴影贴图小窗 |
| `voutline/foutline` | 选中描边：沿法线外扩 + 只画背面 |
| `vglow/fglow` | 灯泡光晕：面向相机的公告板 + 加法混合 |

---

## 十、实现要点与踩坑记录

1. **行主序 vs 列主序**
   `MV.js` 用 `m[row][col]` 行主序存矩阵，`uniformMatrix4fv(transpose=false)` 按列主序
   解析。直接把 `flatten(m)` 传上去等于转置，平移会跑到第 4 行、旋转反向。
   `main.js` 的 `uploadMat4()` / `uploadMat3()` 按 `scratch[col*4+row] = m[row][col]`
   展开，不额外分配内存。

2. **立方体深度附件的挂法**
   在 ANGLE/D3D11 上，`framebufferTextureLayer(..., DEPTH_ATTACHMENT, cubeTex, 0, face)`
   会报 `MISSING_ATTACHMENT`；必须用 `framebufferTexture2D(..., DEPTH_ATTACHMENT,
   TEXTURE_CUBE_MAP_POSITIVE_X + face, cubeTex, 0)`。这也是本项目在实现点光源阴影时
   实际踩到的坑。

3. **切换 program 后要切回来**
   灯泡光晕使用单独的 `progGlow`，绘制时会切走当前 program。半透明 pass 开头显式
   `gl.useProgram(progMain)`，否则玻璃球会被当成 glow 四边形绘制（表现为玻璃消失）。

4. **透明物体的描边会"穿透"**
   玻璃球不写深度，若用背面外壳描边，外壳会透过玻璃显示成一整颗青色实心球。
   因此透明物体不做外壳描边，改为片元内的青色边缘高亮；不透明物体仍用外壳。

5. **纹理的 Y 方向**
   2D 纹理统一 `UNPACK_FLIP_Y_WEBGL=true`，UV 约定"v 向上"；立方体贴图不翻转，
   按面方向函数生成。两种约定混用才会出现"天空倒过来"或"木箱贴图上下颠倒"。

6. **法线贴图的切线空间**
   立方体每个面的 `T×B=N`（右手系），片元里用 `B = cross(N,T)`；
   `aTangent` 由几何生成器与 UV 同向给出。法线贴图由高度场梯度生成，
   木纹/板缝/铁角板的高度差异都是程序化的。

7. **Toon 与点光源**
   只对方向光做色阶量化；若把点光源也量化，大面积地面会出现一圈圈同心色带，
   反而盖过了物体的 Toon 观感。

8. **不透明度与渲染分类**
   `opacity` 可在面板实时调整，因此每帧按当前 opacity 重新分拣
   `scene.opaque / scene.transparent`，否则把不透明物体调成半透明后不会进入混合 pass。

9. **阴影偏移的两道保险**
   `bias` 解决"同一表面与自身深度比较"的自阴影；`normalOffset` 沿法线把采样点抬起，
   在低分辨率和大范围下更稳定。两者都调到 0 会出现条纹；bias 过大会使阴影脱离。

10. **拾取的点击判定**
    按下到抬起的总位移 < 4 CSS 像素才算点击，避免拖拽旋转视角结束时误选中物体。

---

## 十一、素材与引用

| 资产 | 出处 |
|---|---|
| `Common/MV.js`、`flatten.js`、`initShaders.js`、`utility.js` | 教材 8E 官方配套代码（<https://www.interactivecomputergraphics.com/8E/Code/Common/>） |
| 全部 `.png` 纹理（地面/墙面/木箱/法线/天空盒/反射探针） | 本项目 `tools/gen_textures.py` 程序化生成，无外部图片素材 |
| `screenshots/*.png` | 用无头 Edge（ANGLE D3D11）真实渲染本项目页面后截取 |
| 参考 | 教材 Ch6（光照）、Ch7.6（环境贴图）、Ch8.8（阴影贴图）、3.9（拾取） |

说明：`Common/MV.js` 在 AP2 中修正过 `rotate(angle, axis)` 的 4 个非对角元素符号
（等价于绕任意轴旋转 −angle），本项目的 `Common/` 沿用了该修正，未做其他改动。

---

## 十二、已测试项

在本地 `python -m http.server 8099` + Edge（WebGL 2.0 / ANGLE D3D11）下逐项测试：

- 默认加载：17 个物体、2 种光源、纹理与 2 张 cubemap 全部加载成功，控制台 0 错误；
- 三分量开关 × 4 组合截图；环境光强度滑条实时改变亮度；
- 太阳方位/高度/强度/颜色、点光强度/颜色实时生效；
- 材质面板：颜色 / 镜面强度 / 高光指数 / 反射率 / 法线强度 / 不透明度 全部实时生效；
  不透明度从 1 改到 0.5 后物体进入透明 pass（已验证）；
- 拾取：点击木箱得到 id 6，青边高亮，面板标题/参数切换为木箱；点击地面取消；
- 键盘 1/2/3/0/P/空格/S/M/R 全部生效；拖拽改变 az/el；滚轮改变 dist；
- 阴影：方向光 + 点光两套；分辨率 512/1024/2048 切换后 FBO 重建成功；
  bias 0 → 自阴影条纹，bias 0.05 → 阴影脱离；阴影贴图小窗与标签正确显示；
- 点光源阴影：只开点光时物体投影方向正确；
- 法线贴图开/关对比；UV 调试视图；
- Blinn–Phong / Toon 切换与左右分屏；Phong/Toon 分屏标签正确；
- 玻璃球透明混合、点光/方向光阴影、选中时的青色高亮；
- 1600×1000 / 1440×900 / 1200×800 / 1000×720 多种窗口尺寸，投影与缩略图自适应。

> 说明：本项目是静态场景（无自转/公转动画），渲染循环持续运行以响应交互；
> 状态栏的 fps 在无头环境下不受 vsync 限制，真实浏览器约为 60 fps。
