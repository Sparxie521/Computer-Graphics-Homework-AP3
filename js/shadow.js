/* =============================================================================
 *  shadow.js —— 阴影贴图资源与光源矩阵（不含具体绘制）
 *
 *  两套阴影：
 *    1. 方向光：一张 2D 深度纹理（DEPTH_COMPONENT24）+ 一张颜色附件（仅用于
 *       把深度图可视化到右下角小窗）。正交阴影相机覆盖庭院。
 *    2. 点光源：立方体深度纹理（6 个面各一张），每个面用 90° 透视相机渲染。
 *
 *  绘制本身由 main.js 的 drawDepthPass() 完成：本模块只负责
 *      · 创建 / 重建 FBO 与纹理
 *      · 计算 lightViewProj（方向光）与 6 个面的 lightVP（点光）
 *      · 把每一遍的 FBO 绑定、清屏、视口设置好
 * ========================================================================== */
(function (global) {
  'use strict';

  var Shadow = {};

  var DIR_CENTER = [0, 1.2, 0];

  function sunDirection(azDeg, elDeg) {
    var az = radians(azDeg), el = radians(elDeg);
    return vec3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
  }

  function deleteDir(gl, D) {
    if (!D) return;
    if (D.fbo) gl.deleteFramebuffer(D.fbo);
    if (D.tex) gl.deleteTexture(D.tex);
    if (D.debugTex) gl.deleteTexture(D.debugTex);
  }

  function buildDir(gl, size) {
    var D = { size: size };

    D.tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, D.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, size, size, 0,
                  gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);

    // 颜色附件：深度写入时顺便写 gl_FragCoord.z，仅供调试视图显示
    D.debugTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, D.debugTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    D.fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, D.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, D.debugTex, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, D.tex, 0);
    var ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);

    if (!ok) throw new Error('方向光阴影 FBO 不完整（' + size + '²）');
    return D;
  }

  function buildPoint(gl, size) {
    var P = { size: size };

    P.tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, P.tex);
    for (var i = 0; i < 6; i++) {
      gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, 0, gl.DEPTH_COMPONENT24,
                    size, size, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    }
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);

    P.fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, P.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT,
                            gl.TEXTURE_CUBE_MAP_POSITIVE_X, P.tex, 0);
    gl.drawBuffers([gl.NONE]);
    var ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, null);

    if (!ok) throw new Error('点光源阴影立方体贴图 FBO 不完整（' + size + '²）');
    return P;
  }

  /**
   * @param {WebGL2RenderingContext} gl
   * @param {object} cfg CONFIG.shadow
   */
  Shadow.create = function (gl, cfg) {
    var S = {
      dir: buildDir(gl, cfg.mapSize),
      point: buildPoint(gl, cfg.pointMapSize),
      sunDir: sunDirection(CONFIG.light.sunAz, CONFIG.light.sunEl),
      sunPos: vec3(0, 0, 0),
      lightVP: mat4(),
      pointVP: [],
      pointPos: vec3(CONFIG.light.pointPos[0], CONFIG.light.pointPos[1], CONFIG.light.pointPos[2])
    };

    S.setDirSize = function (size) {
      if (size === S.dir.size) return;
      deleteDir(gl, S.dir);
      S.dir = buildDir(gl, size);
    };

    S.setPointSize = function (size) {
      if (size === S.point.size) return;
      gl.deleteFramebuffer(S.point.fbo);
      gl.deleteTexture(S.point.tex);
      S.point = buildPoint(gl, size);
    };

    /** 重算方向光阴影相机：光源沿 sunDir 放到 center + dir·30，正交投影覆盖庭院 */
    S.updateSun = function (azDeg, elDeg, extent) {
      S.sunDir = sunDirection(azDeg, elDeg);
      S.sunPos = vec3(DIR_CENTER[0] + S.sunDir[0] * 30,
                      DIR_CENTER[1] + S.sunDir[1] * 30,
                      DIR_CENTER[2] + S.sunDir[2] * 30);
      var view = lookAt(S.sunPos, vec3(DIR_CENTER[0], DIR_CENTER[1], DIR_CENTER[2]), vec3(0, 1, 0));
      var proj = ortho(-extent, extent, -extent, extent, cfg.near, cfg.far);
      S.lightVP = mult(proj, view);
      return S.lightVP;
    };

    /** 重算点光源 6 个面的 viewProj（与立方体贴图面朝向严格对应） */
    S.updatePoint = function (pos) {
      S.pointPos = vec3(pos[0], pos[1], pos[2]);
      var proj = perspective(90, 1, cfg.pointNear, cfg.pointFar);
      var dirs = [
        [1, 0, 0, 0, -1, 0],
        [-1, 0, 0, 0, -1, 0],
        [0, 1, 0, 0, 0, 1],
        [0, -1, 0, 0, 0, -1],
        [0, 0, 1, 0, -1, 0],
        [0, 0, -1, 0, -1, 0]
      ];
      S.pointVP = dirs.map(function (d) {
        var v = lookAt(S.pointPos,
                       vec3(S.pointPos[0] + d[0], S.pointPos[1] + d[1], S.pointPos[2] + d[2]),
                       vec3(d[3], d[4], d[5]));
        return mult(proj, v);
      });
      return S.pointVP;
    };

    /** 绑定方向光阴影 FBO 并清屏；返回后由调用方绘制 */
    S.beginDir = function () {
      gl.bindFramebuffer(gl.FRAMEBUFFER, S.dir.fbo);
      gl.viewport(0, 0, S.dir.size, S.dir.size);
      gl.colorMask(true, true, true, true);
      gl.clearColor(1, 1, 1, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    };

    /** 点光阴影：第 face 面 */
    S.beginPointFace = function (face) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, S.point.fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT,
                              gl.TEXTURE_CUBE_MAP_POSITIVE_X + face, S.point.tex, 0);
      gl.drawBuffers([gl.NONE]);
      gl.viewport(0, 0, S.point.size, S.point.size);
      gl.clear(gl.DEPTH_BUFFER_BIT);
    };

    S.end = function () {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    };

    S.sunDirection = sunDirection;
    return S;
  };

  global.Shadow = Shadow;
})(window);
