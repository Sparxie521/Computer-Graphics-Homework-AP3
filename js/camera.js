/* =============================================================================
 *  camera.js —— 环绕相机：球坐标（方位角 az / 俯仰角 el / 距离 dist）+ 观察目标
 *
 *  用 lookAt(eye, at, up) 得到视图矩阵。az = 0° 时相机在目标的 +z 方向，
 *  el = 0° 为水平，el → 90° 转到正上方。
 *  视线方向由 lookAt 内部计算，不需要手写旋转矩阵。
 * ========================================================================== */
(function (global) {
  'use strict';

  var CFG = CONFIG.camera;

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  function createCamera() {
    var C = {
      az: CFG.az,
      el: CFG.el,
      dist: CFG.dist,
      target: vec3(CFG.target[0], CFG.target[1], CFG.target[2]),
      eye: vec3(0, 0, 0),
      view: mat4(),
      presetName: 'overview',
      fov: CONFIG.render.fov,
      near: CONFIG.render.near,
      far: CONFIG.render.far
    };

    C.update = function () {
      var ce = Math.cos(radians(C.el));
      var se = Math.sin(radians(C.el));
      var az = radians(C.az);
      C.eye = vec3(
        C.target[0] + C.dist * ce * Math.sin(az),
        C.target[1] + C.dist * se,
        C.target[2] + C.dist * ce * Math.cos(az)
      );
      C.view = lookAt(C.eye, C.target, vec3(0, 1, 0));
    };

    C.projection = function (aspect) {
      return perspective(C.fov, aspect, C.near, C.far);
    };

    /** 拖拽旋转（像素 → 度） */
    C.drag = function (dx, dy) {
      C.az -= dx * CFG.dragSpeed;
      C.el = clamp(C.el + dy * CFG.dragSpeed, 1, 88);
    };

    /** 滚轮推拉：指数缩放，远近手感一致 */
    C.zoom = function (deltaY) {
      C.dist = clamp(C.dist * Math.exp(deltaY * CFG.zoomSpeed), CFG.minDist, CFG.maxDist);
    };

    C.applyPreset = function (name) {
      var p = CONFIG.presets[name];
      if (!p) return false;
      C.target = vec3(p.target[0], p.target[1], p.target[2]);
      C.az = p.az;
      C.el = p.el;
      C.dist = p.dist;
      C.presetName = name;
      return true;
    };

    C.reset = function () {
      C.applyPreset('overview');
    };

    return C;
  }

  global.createCamera = createCamera;
})(window);
