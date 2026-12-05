/* =============================================================================
 *  textures.js —— 位图纹理与立方体环境贴图的加载
 *
 *  2D 纹理（地面 / 墙面 / 木箱 / 法线贴图）：
 *      ★ UNPACK_FLIP_Y_WEBGL = true
 *      位图文件是「第 0 行在最上面」存储的，而纹理坐标的原点在左下角。
 *      不翻转时，图像顶部会对应 v = 0，球体上就成了上下颠倒。
 *      本项目全部 2D 纹理统一翻转，UV 约定为「v 向上」。
 *
 *  立方体环境贴图（6 张天空图）：
 *      ★ 不翻转（FLIP_Y = false）
 *      立方体贴图的每个面采用 OpenGL 约定：面图像的第 0 行对应 t = 0。
 *      六张图由 tools/gen_textures.py 按同一方向函数逐像素生成，
 *      因此面与面的接缝天然连续。
 * ========================================================================== */
(function (global) {
  'use strict';

  var Tex = {};

  function configure2D(gl, tex, aniso) {
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    if (aniso) {
      var max = gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT);
      gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, max));
    }
  }

  /** 加载一张 2D 纹理 → Promise<WebGLTexture> */
  Tex.load2D = function (gl, url, aniso) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () {
        var tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);       // ★ 上下翻转
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);      // 复位全局状态
        configure2D(gl, tex, aniso);
        gl.bindTexture(gl.TEXTURE_2D, null);
        resolve(tex);
      };
      img.onerror = function () { reject(new Error('纹理加载失败：' + url)); };
      img.src = url;
    });
  };

  /** 加载立方体环境贴图（6 张图）→ Promise<WebGLTexture> */
  Tex.loadCube = function (gl, map) {
    var faces = [
      ['px', gl.TEXTURE_CUBE_MAP_POSITIVE_X],
      ['nx', gl.TEXTURE_CUBE_MAP_NEGATIVE_X],
      ['py', gl.TEXTURE_CUBE_MAP_POSITIVE_Y],
      ['ny', gl.TEXTURE_CUBE_MAP_NEGATIVE_Y],
      ['pz', gl.TEXTURE_CUBE_MAP_POSITIVE_Z],
      ['nz', gl.TEXTURE_CUBE_MAP_NEGATIVE_Z]
    ];
    var tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);          // ★ 立方体贴图不翻转
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);

    return Promise.all(faces.map(function (f) {
      return new Promise(function (resolve, reject) {
        var img = new Image();
        img.onload = function () {
          gl.bindTexture(gl.TEXTURE_CUBE_MAP, tex);
          gl.texImage2D(f[1], 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
          resolve();
        };
        img.onerror = function () { reject(new Error('环境贴图加载失败：' + map[f[0]])); };
        img.src = map[f[0]];
      });
    })).then(function () {
      gl.bindTexture(gl.TEXTURE_CUBE_MAP, tex);
      gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
      gl.bindTexture(gl.TEXTURE_CUBE_MAP, null);
      return tex;
    });
  };

  /** 批量加载 2D 纹理：{ name: url } → Promise<{ name: WebGLTexture }> */
  Tex.loadAll = function (gl, map) {
    var aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    var keys = Object.keys(map);
    return Promise.all(keys.map(function (k) { return Tex.load2D(gl, map[k], aniso); }))
      .then(function (list) {
        var out = {};
        keys.forEach(function (k, i) { out[k] = list[i]; });
        return out;
      });
  };

  global.Tex = Tex;
})(window);
