/* =============================================================================
 *  picking.js —— 颜色编码拾取（教材 3.9 的 picking 思路）
 *
 *  1. 把场景以"每个物体一个纯色 id"再画一遍，渲染到离屏 FBO
 *     （1 个 RGBA8 颜色附件 + 1 个深度 renderbuffer，保证遮挡关系正确）。
 *  2. 点击时用 gl.readPixels 读回该像素的颜色，RGB 就是物体 id。
 *  3. 颜色用 RGBA8 编码，避免浮点误差；id 从 1 开始，0 表示背景。
 *
 *  这套做法与"射线求交"相比不需要在 CPU 上解算几何，代价是每次点击多一遍绘制；
 *  拾取 FBO 只在点击时渲染一次，不影响正常帧率。
 * ========================================================================== */
(function (global) {
  'use strict';

  var Picking = {};

  Picking.create = function (gl) {
    var P = {
      fbo: gl.createFramebuffer(),
      colorTex: gl.createTexture(),
      depthBuf: gl.createRenderbuffer(),
      width: 1,
      height: 1
    };

    gl.bindTexture(gl.TEXTURE_2D, P.colorTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    gl.bindRenderbuffer(gl.RENDERBUFFER, P.depthBuf);

    P.resize = function (w, h) {
      if (w === P.width && h === P.height) return;
      P.width = w; P.height = h;

      gl.bindTexture(gl.TEXTURE_2D, P.colorTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);

      gl.bindRenderbuffer(gl.RENDERBUFFER, P.depthBuf);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);

      gl.bindFramebuffer(gl.FRAMEBUFFER, P.fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, P.colorTex, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, P.depthBuf);
      var ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (!ok) throw new Error('拾取 FBO 不完整');
    };

    P.begin = function () {
      gl.bindFramebuffer(gl.FRAMEBUFFER, P.fbo);
      gl.viewport(0, 0, P.width, P.height);
      gl.colorMask(true, true, true, true);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    };

    P.end = function () {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    };

    /** 读取设备像素坐标 (px, py)（原点在左上）处的 id；py 会自动翻转 */
    P.read = function (px, py) {
      if (px < 0 || py < 0 || px >= P.width || py >= P.height) return 0;
      var buf = new Uint8Array(4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, P.fbo);
      gl.readPixels(px, P.height - 1 - py, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return buf[0] + (buf[1] << 8) + (buf[2] << 16);
    };

    return P;
  };

  global.Picking = Picking;
})(window);
