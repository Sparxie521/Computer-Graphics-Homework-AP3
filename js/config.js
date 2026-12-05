/* =============================================================================
 *  config.js —— 全场景参数集中配置
 *
 *  这里只放"数据"：相机预设、光源默认值、材质库、物体清单、阴影参数。
 *  改物体位置 / 大小 / 材质，只需要动这个文件；其余模块不含魔法数字。
 *
 *  坐标约定：y 轴向上，地面 y = 0；庭院范围 x,z ∈ [-9, 9]，
 *  后墙在 z = -8.9、左墙在 x = -8.9（只砌两面墙，留出观察与进光方向）。
 * ========================================================================== */

var CONFIG = {

  /* ---------------- 渲染与相机 ---------------- */
  render: {
    fov: 42,              // 透视投影垂直视场角（度）
    near: 0.1,
    far: 260,
    maxPixelRatio: 2
  },

  camera: {
    az: 34, el: 11, dist: 17.0,
    target: [0.3, 1.1, 0.0],
    dragSpeed: 0.28,      // 度 / 像素
    zoomSpeed: 0.0011,
    minDist: 4.5,
    maxDist: 34
  },

  presets: {
    overview: { target: [0.3, 1.1, 0.0], az: 34, el: 11, dist: 17.0 },
    still:    { target: [-0.1, 1.20, -0.4], az: 26, el: 12, dist: 11.4 },
    gold:     { target: [-2.70, 1.60, -2.30], az: -8, el: 12, dist: 5.0 },
    crate:    { target: [2.10, 0.95, -1.90], az: 54, el: 15, dist: 4.6 },
    vase:     { target: [0.30, 1.05, 2.40], az: -24, el: 14, dist: 5.2 },
    glass:    { target: [3.70, 0.75, 2.30], az: 26, el: 8, dist: 3.9 },
    lamp:     { target: [-5.60, 2.20, 1.40], az: -62, el: 6, dist: 6.5 },
    shadow:   { target: [1.6, 0.5, -1.0], az: 44, el: 40, dist: 14.5 }
  },

  /* ---------------- 光照默认值 ----------------
   * sun 为方向光：az / el 决定"太阳在场景中的方位"，方向光本身没有位置，
   * 但为了阴影相机，会沿该方向把光源放到 center + dir * 30 处。
   * 环境光颜色表示天空 / 地面反弹光的颜色，强度由面板滑条控制（0–1）。
   */
  light: {
    sunAz: -58, sunEl: 45,
    sunColor: [1.00, 0.95, 0.86],
    sunIntensity: 1.15,
    ambientColor: [0.46, 0.55, 0.68],
    ambientStrength: 0.42,
    pointPos: [-5.70, 2.78, 1.40],
    pointColor: [1.00, 0.70, 0.40],
    pointIntensity: 3.0,

    /* 点光衰减：1 / (1 + k1·d + k2·d²)，d 为到光源的距离 */
    pointAtten: { k1: 0.14, k2: 0.07 }
  },

  /* ---------------- 阴影 ----------------
   * dir   ：方向光阴影贴图（正交阴影相机）
   * point ：点光源阴影（立方体阴影贴图，6 面各渲染一遍）
   */
  shadow: {
    enabled: true,
    mapSize: 2048,          // 512 / 1024 / 2048 / 4096，面板可调
    extent: 12.5,           // 正交阴影相机的半宽（覆盖 [−e, e]²）
    near: 0.5,
    far: 60,
    bias: 0.0022,
    normalOffset: 0.035,    // 沿法线把采样点抬起，抑制自阴影条纹
    pcfRadius: 1.0,         // 3×3 PCF 的采样间距（纹素）

    pointEnabled: true,
    pointMapSize: 512,      // 立方体阴影贴图每面分辨率
    pointNear: 0.12,
    pointFar: 34,
    pointBias: 0.0030
  },

  /* ---------------- 材质库 ----------------
   * color          漫反射颜色 kd（有纹理时作为纹理的乘法色）
   * specular       镜面强度 ks（0–1）
   * shininess      高光指数 n（越大高光越锐利）
   * reflectivity   环境反射混合比例（0 = 不反光，1 = 全反射）
   * metal          环境反射的色调是否乘 kd（金属的反射带自身颜色）
   * normalStrength 法线贴图强度（无贴图时忽略）
   * opacity        不透明度（<1 走透明混合）
   */
  materials: {
    floor: { color: [0.90, 0.88, 0.84], specular: 0.10, shininess: 18, reflectivity: 0.02, metal: 0.0, normalStrength: 1.0, opacity: 1 },
    wall:  { color: [1.00, 0.98, 0.95], specular: 0.03, shininess: 8,  reflectivity: 0.00, metal: 0.0, normalStrength: 1.0, opacity: 1 },
    gold:  { color: [1.00, 0.70, 0.28], specular: 0.90, shininess: 200, reflectivity: 0.66, metal: 1.0, normalStrength: 1.0, opacity: 1 },
    crate: { color: [1.00, 1.00, 1.00], specular: 0.14, shininess: 26, reflectivity: 0.03, metal: 0.0, normalStrength: 0.85, opacity: 1 },
    vase:  { color: [0.14, 0.52, 0.58], specular: 0.90, shininess: 190, reflectivity: 0.26, metal: 0.25, normalStrength: 1.0, opacity: 1 },
    brass: { color: [0.88, 0.62, 0.24], specular: 1.00, shininess: 80, reflectivity: 0.55, metal: 0.85, normalStrength: 1.0, opacity: 1 },
    stone: { color: [0.72, 0.69, 0.62], specular: 0.06, shininess: 14, reflectivity: 0.03, metal: 0.0, normalStrength: 1.0, opacity: 1 },
    metal: { color: [0.28, 0.29, 0.32], specular: 0.65, shininess: 60, reflectivity: 0.30, metal: 0.7, normalStrength: 1.0, opacity: 1 },
    glass: { color: [0.42, 0.62, 0.72], specular: 1.00, shininess: 220, reflectivity: 0.60, metal: 0.0, normalStrength: 1.0, opacity: 0.50 },
    bulb:  { color: [1.00, 0.86, 0.58], specular: 0.00, shininess: 1, reflectivity: 0.00, metal: 0.0, normalStrength: 1.0, opacity: 1, emissive: 3.2 }
  },

  /* ---------------- 物体清单 ----------------
   * mesh     : geometry.js 里的网格名
   * scale    : 网格的缩放（单位盒 / 单位球靠它变成实际尺寸）
   * uvScale  : 纹理坐标平铺倍数
   * tex      : 漫反射纹理键（textures 目录）
   * normalMap: 法线纹理键
   * cast     : 是否参与阴影深度渲染
   * closed   : 是否闭合网格（闭合的才画描边外壳）
   */
  objects: [
    { id: 1,  name: '地面',      mesh: 'floor',  mat: 'floor',  tex: 'floor', uvScale: [7, 7], pickable: false, cast: false, closed: false },
    { id: 2,  name: '后墙',      mesh: 'box',    mat: 'wall',   tex: 'wall',  uvScale: [5, 1.6], pickable: true, cast: true, closed: true,
      translate: [0, 2.60, -8.90], scale: [18, 5.2, 0.45] },
    { id: 3,  name: '左墙',      mesh: 'box',    mat: 'wall',   tex: 'wall',  uvScale: [5, 1.6], pickable: true, cast: true, closed: true,
      translate: [-8.90, 1.60, 0], scale: [0.45, 3.2, 18] },

    { id: 4,  name: '金球',      mesh: 'sphere', mat: 'gold',   tex: null,    uvScale: [1, 1], pickable: true, cast: true, closed: true,
      translate: [-2.70, 1.60, -2.30], scale: [1.05, 1.05, 1.05] },
    { id: 5,  name: '球座',      mesh: 'box',    mat: 'stone',  tex: 'wall',  uvScale: [1.2, 0.4], pickable: true, cast: true, closed: true,
      translate: [-2.70, 0.275, -2.30], scale: [1.90, 0.55, 1.90] },

    { id: 6,  name: '木箱',      mesh: 'box',    mat: 'crate',  tex: 'crate', normalMap: 'crateNormal', uvScale: [1, 1], pickable: true, cast: true, closed: true,
      translate: [2.10, 0.75, -1.90], rotateY: 22, scale: [1.5, 1.5, 1.5] },

    { id: 7,  name: '陶瓶',      mesh: 'vase',   mat: 'vase',   tex: null,    uvScale: [1, 1], pickable: true, cast: true, closed: true,
      translate: [0.30, 0.26, 2.40] },
    { id: 8,  name: '瓶座',      mesh: 'box',    mat: 'stone',  tex: 'wall',  uvScale: [0.7, 0.2], pickable: true, cast: true, closed: true,
      translate: [0.30, 0.13, 2.40], scale: [1.05, 0.26, 1.05] },

    { id: 9,  name: '铜环',      mesh: 'torus',  mat: 'brass',  tex: null,    uvScale: [1, 1], pickable: true, cast: true, closed: true,
      translate: [-3.70, 0.66, 2.60] },
    { id: 10, name: '环座',      mesh: 'box',    mat: 'stone',  tex: 'wall',  uvScale: [1, 0.3], pickable: true, cast: true, closed: true,
      translate: [-3.70, 0.21, 2.60], scale: [1.70, 0.42, 1.70] },

    { id: 11, name: '玻璃球',    mesh: 'sphere', mat: 'glass',  tex: null,    uvScale: [1, 1], pickable: true, cast: true, closed: true,
      translate: [3.70, 0.72, 2.30], scale: [0.72, 0.72, 0.72] },

    { id: 12, name: '灯杆',      mesh: 'pole',   mat: 'metal',  tex: null,    uvScale: [1, 1], pickable: true, cast: true, closed: true,
      translate: [-6.60, 0.00, 1.40] },
    { id: 13, name: '灯座',      mesh: 'lampBase', mat: 'metal', tex: null,    uvScale: [1, 1], pickable: true, cast: true, closed: true,
      translate: [-6.60, 0.00, 1.40] },
    { id: 14, name: '灯臂',      mesh: 'arm',    mat: 'metal',  tex: null,    uvScale: [1, 1], pickable: true, cast: true, closed: true,
      translate: [-6.60, 2.96, 1.40], rotateZ: -90 },
    { id: 15, name: '灯泡',      mesh: 'sphere', mat: 'bulb',   tex: null,    uvScale: [1, 1], pickable: true, cast: false, closed: true,
      translate: [-5.70, 2.78, 1.40], scale: [0.17, 0.17, 0.17] },

    { id: 16, name: '右矮墙',    mesh: 'box',    mat: 'wall',   tex: 'wall',  uvScale: [5, 0.55], pickable: true, cast: true, closed: true,
      translate: [8.90, 0.65, 0], scale: [0.45, 1.3, 18] },
    { id: 17, name: '石凳',      mesh: 'box',    mat: 'stone',  tex: 'wall',  uvScale: [1.4, 0.4], pickable: true, cast: true, closed: true,
      translate: [5.10, 0.23, -3.20], rotateY: 12, scale: [1.9, 0.46, 0.7] }
  ],

  defaultSelectedId: 4,

  /* ---------------- 纹理文件 ---------------- */
  textures: {
    floor: 'textures/floor_stone.png',
    wall: 'textures/wall_stone.png',
    crate: 'textures/crate_wood.png',
    crateNormal: 'textures/crate_normal.png'
  },

  envMap: {
    px: 'textures/env_px.png', nx: 'textures/env_nx.png',
    py: 'textures/env_py.png', ny: 'textures/env_ny.png',
    pz: 'textures/env_pz.png', nz: 'textures/env_nz.png'
  },

  /* 反射探针：一张"庭院墙面"的环境立方体贴图，只用于材质反射（不是天空盒）。
   * 天空盒用上面那张纯天空图；反射用这张带墙面的图，金球才能反射出暖色墙面。 */
  probeMap: {
    px: 'textures/probe_px.png', nx: 'textures/probe_nx.png',
    py: 'textures/probe_py.png', ny: 'textures/probe_ny.png',
    pz: 'textures/probe_pz.png', nz: 'textures/probe_nz.png'
  },

  /* ---------------- 网格细分 ---------------- */
  mesh: {
    sphereLat: 40, sphereLong: 72,
    torusMajor: 96, torusTube: 40,
    vaseSegments: 64
  },

  colors: {
    outline: [0.30, 0.88, 1.00, 1.0]
  }
};
