/* =============================================================================
 *  scene.js —— 场景数据：物体清单 → 模型矩阵 + 材质副本
 *
 *  本文件不含任何 WebGL 调用：只做矩阵与数据准备，便于脱离 GL 单独检查。
 *  物体是"扁平列表"（AP3 不要求层级变换），每个物体的变换按
 *      M = T · R · S
 *  组合，其中 R 只支持绕单一坐标轴旋转（清单里 rotateX / rotateY / rotateZ）。
 * ========================================================================== */
(function (global) {
  'use strict';

  var Scene = {};

  /** 深拷贝材质，避免两个物体共享同一个材质对象 */
  function cloneMaterial(src) {
    var m = {};
    for (var k in src) {
      if (Array.isArray(src[k])) m[k] = src[k].slice();
      else m[k] = src[k];
    }
    return m;
  }

  /** 模型矩阵：T · R · S */
  function modelOf(o) {
    var t = o.translate || [0, 0, 0];
    var m = translate(t[0], t[1], t[2]);
    if (o.rotateX) m = mult(m, rotateX(o.rotateX));
    if (o.rotateY) m = mult(m, rotateY(o.rotateY));
    if (o.rotateZ) m = mult(m, rotateZ(o.rotateZ));
    if (o.scale) m = mult(m, scale(o.scale[0], o.scale[1], o.scale[2]));
    return m;
  }

  /** 法线矩阵 = inverse(transpose(M)) 的左上 3×3（处理非等比缩放） */
  function normalMat3(m) {
    var a = inverse(transpose(m));
    return [
      [a[0][0], a[0][1], a[0][2]],
      [a[1][0], a[1][1], a[1][2]],
      [a[2][0], a[2][1], a[2][2]]
    ];
  }

  /**
   * 构建场景。
   * @returns {{objects: Array, byId: Object, opaque: Array, transparent: Array}}
   */
  Scene.build = function () {
    var objects = CONFIG.objects.map(function (src) {
      var o = {};
      for (var k in src) {
        if (Array.isArray(src[k])) o[k] = src[k].slice();
        else o[k] = src[k];
      }
      o.material = cloneMaterial(CONFIG.materials[src.mat]);
      o.material.texture = src.tex || null;
      o.material.normalTexture = src.normalMap || null;
      o.material.uvScale = src.uvScale || [1, 1];
      o.model = modelOf(o);
      o.normalMat = normalMat3(o.model);
      return o;
    });

    var byId = {};
    objects.forEach(function (o) { byId[o.id] = o; });

    return {
      objects: objects,
      byId: byId,
      opaque: objects.filter(function (o) { return o.material.opacity >= 0.999; }),
      transparent: objects.filter(function (o) { return o.material.opacity < 0.999; }),
      pickables: objects.filter(function (o) { return o.pickable; })
    };
  };

  /** 拾取颜色：id 编码进 RGB（id 从 1 开始，0 表示背景） */
  Scene.pickColor = function (id) {
    return [(id & 0xff) / 255, ((id >> 8) & 0xff) / 255, 0, 1];
  };

  global.Scene = Scene;
})(window);
