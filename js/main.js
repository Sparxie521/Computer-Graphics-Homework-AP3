/* =============================================================================
 *  main.js —— 主程序：WebGL 初始化 / 资源上传 / 渲染通道 / 交互分发
 *
 *  渲染一帧的顺序（对应教材 Ch8 的阴影两遍法 + 拾取）：
 *    ① 阴影第一遍：方向光 → 深度纹理；点光 → 立方体深度纹理（6 个面）
 *    ② 主渲染：天空盒 → 不透明物体（Phong + 纹理 + 环境反射 + 阴影）
 *    ③ 半透明物体（玻璃球，混合）
 *    ④ 选中物体的描边外壳（cull FRONT）
 *    ⑤ 调试用阴影贴图小窗
 *
 *  分屏对比时 ②③④ 在左右两个 scissor 区域各画一遍，只有着色模型不同。
 *  拾取（点击时）额外渲染一遍纯色 id，readPixels 读回。
 * ========================================================================== */
(function () {
  'use strict';

  /* ======================= 0. 页面元素与查询参数 ======================= */

  var canvas = document.getElementById('glcanvas');
  var statusEl = document.getElementById('status');
  var loadingEl = document.getElementById('loading');
  var errEl = document.getElementById('err');
  var panelEl = document.getElementById('panel');
  var insetLabel = document.getElementById('inset-label');
  var Q = new URLSearchParams(location.search);

  window.__READY__ = false;
  window.__ERR__ = null;

  function fail(msg) {
    window.__ERR__ = msg;
    loadingEl.classList.add('hidden');
    errEl.classList.remove('hidden');
    errEl.textContent = msg;
    console.error(msg);
  }

  var gl = canvas.getContext('webgl2', {
    antialias: true,
    alpha: false,
    preserveDrawingBuffer: Q.has('shot')
  });
  if (!gl) {
    fail('此浏览器不支持 WebGL 2.0。\n请使用新版 Chrome / Edge / Firefox，并确认硬件加速已开启。');
    return;
  }

  /* ======================= 1. 着色器程序 ======================= */

  var progMain = initShaders(gl, 'vmain', 'fmain');
  var progDepth = initShaders(gl, 'vdepth', 'fdepth');
  var progPick = initShaders(gl, 'vpick', 'fpick');
  var progSky = initShaders(gl, 'vsky', 'fsky');
  var progQuad = initShaders(gl, 'vquad', 'fquad');
  var progOutline = initShaders(gl, 'voutline', 'foutline');
  var progGlow = initShaders(gl, 'vglow', 'fglow');

  [progMain, progDepth, progPick, progSky, progQuad, progOutline, progGlow].forEach(function (p) {
    if (!p || p === -1) {
      fail('着色器编译 / 链接失败，请查看控制台（F12）中的 GLSL 错误日志。');
    }
  });
  if (window.__ERR__) return;

  function uniforms(prog, names) {
    var o = {};
    names.forEach(function (n) { o[n] = gl.getUniformLocation(prog, n); });
    return o;
  }

  var U = {
    main: uniforms(progMain, [
      'uModel', 'uView', 'uProj', 'uNormalMat', 'uUVScale',
      'uBaseMap', 'uUseTex', 'uNormalMap', 'uUseNormalMap', 'uNormalStrength',
      'uDiffuseColor', 'uSpecular', 'uShininess', 'uReflectivity', 'uMetal',
      'uOpacity', 'uEmissive', 'uEmissiveColor',
      'uAmbientColor', 'uAmbientStrength', 'uCompAmbient', 'uCompDiffuse', 'uCompSpecular',
      'uSunDir', 'uSunColor', 'uSunIntensity',
      'uPointPos', 'uPointColor', 'uPointIntensity', 'uPointK1', 'uPointK2',
      'uShadowMap', 'uLightVP', 'uShadowOn', 'uShadowTexel', 'uShadowBias',
      'uShadowRadius', 'uShadowNormalOffset',
      'uPointShadowMap', 'uPointShadowOn', 'uPointNear', 'uPointFar', 'uPointBias',
      'uCameraPos', 'uEnvMap', 'uShadingMode', 'uToonSteps',
      'uSelected', 'uSelectionColor', 'uDebugUV'
    ]),
    depth: uniforms(progDepth, ['uModel', 'uLightVP']),
    pick: uniforms(progPick, ['uModel', 'uView', 'uProj', 'uPickColor']),
    sky: uniforms(progSky, ['uView', 'uProj', 'uScale', 'uEnvMap']),
    quad: uniforms(progQuad, ['uRect', 'uTex']),
    outline: uniforms(progOutline, ['uModel', 'uView', 'uProj', 'uNormalMat', 'uWidth', 'uColor']),
    glow: uniforms(progGlow, ['uView', 'uProj', 'uCenter', 'uRight', 'uUp', 'uSize', 'uColor', 'uStrength'])
  };

  var A = {
    main: {
      pos: gl.getAttribLocation(progMain, 'aPosition'),
      nrm: gl.getAttribLocation(progMain, 'aNormal'),
      uv: gl.getAttribLocation(progMain, 'aTexCoord'),
      tan: gl.getAttribLocation(progMain, 'aTangent')
    },
    depth: { pos: gl.getAttribLocation(progDepth, 'aPosition') },
    pick: { pos: gl.getAttribLocation(progPick, 'aPosition') },
    sky: { pos: gl.getAttribLocation(progSky, 'aPosition') },
    outline: {
      pos: gl.getAttribLocation(progOutline, 'aPosition'),
      nrm: gl.getAttribLocation(progOutline, 'aNormal')
    },
    quad: { pos: gl.getAttribLocation(progQuad, 'aPos') },
    glow: { pos: gl.getAttribLocation(progGlow, 'aPos') }
  };

  /* ======================= 2. 矩阵上传 =======================
   * MV.js 用行主序嵌套数组（m[row][col]）存矩阵，uniformMatrix*fv 按列主序解读，
   * 直接 flatten 等于转置。统一按 scratch[col*4 + row] = m[row][col] 展开。
   */
  var scratch4 = new Float32Array(16);
  var scratch3 = new Float32Array(9);

  function uploadMat4(loc, m) {
    if (!loc) return;
    var k = 0;
    for (var j = 0; j < 4; j++) {
      for (var i = 0; i < 4; i++) scratch4[k++] = m[i][j];
    }
    gl.uniformMatrix4fv(loc, false, scratch4);
  }

  function uploadMat3(loc, m) {
    if (!loc) return;
    var k = 0;
    for (var j = 0; j < 3; j++) {
      for (var i = 0; i < 3; i++) scratch3[k++] = m[i][j];
    }
    gl.uniformMatrix3fv(loc, false, scratch3);
  }

  function set1f(loc, v) { if (loc) gl.uniform1f(loc, v); }
  function set1i(loc, v) { if (loc) gl.uniform1i(loc, v); }
  function set3f(loc, c) { if (loc) gl.uniform3f(loc, c[0], c[1], c[2]); }
  function set4f(loc, c) { if (loc) gl.uniform4f(loc, c[0], c[1], c[2], c[3]); }

  /* ======================= 3. 网格 ======================= */

  function makeMesh(data) {
    function vbo(arr) {
      var b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
      return b;
    }
    var m = { bufs: [vbo(data.positions)], sizes: [3] };
    if (data.normals) { m.bufs.push(vbo(data.normals)); m.sizes.push(3); }
    if (data.uvs) { m.bufs.push(vbo(data.uvs)); m.sizes.push(2); }
    if (data.tangents) { m.bufs.push(vbo(data.tangents)); m.sizes.push(3); }

    if (data.indices) {
      m.idx = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.idx);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data.indices, gl.STATIC_DRAW);
      m.count = data.indices.length;
    } else {
      m.count = data.positions.length / 3;
    }
    return m;
  }

  var MAX_ATTR = 4;
  function bindMesh(mesh, locs) {
    for (var i = 0; i < MAX_ATTR; i++) gl.disableVertexAttribArray(i);
    for (var k = 0; k < locs.length; k++) {
      var loc = locs[k];
      if (loc < 0) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.bufs[k]);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, mesh.sizes[k], gl.FLOAT, false, 0, 0);
    }
  }

  function drawMesh(mesh) {
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.idx);
    gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
  }

  var MESH = {
    floor: makeMesh(Geom.plane(18)),
    box: makeMesh(Geom.box()),
    sphere: makeMesh(Geom.sphere(CONFIG.mesh.sphereLat, CONFIG.mesh.sphereLong)),
    torus: makeMesh(Geom.torus(0.82, 0.24, CONFIG.mesh.torusMajor, CONFIG.mesh.torusTube)),
    vase: makeMesh(Geom.vase(CONFIG.mesh.vaseSegments)),
    pole: makeMesh(Geom.pole()),
    lampBase: makeMesh(Geom.lampBase()),
    arm: makeMesh(Geom.arm())
  };

  var skyMesh = MESH.box;

  var quadMesh = (function () {
    var b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    return { buf: b };
  })();

  // 灯泡光晕用的公告板四边形（局部坐标 -1..1，由 right / up 展开到世界空间）
  var glowQuad = (function () {
    var b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    return { buf: b };
  })();

  /* ======================= 4. 1×1 辅助纹理 ======================= */

  function solidTexture(rgba) {
    var t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE,
                  new Uint8Array(rgba));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  var whiteTex = solidTexture([255, 255, 255, 255]);
  var blackTex = solidTexture([8, 10, 14, 255]);
  var flatNormalTex = solidTexture([128, 128, 255, 255]);

  /* ======================= 5. 状态 ======================= */

  var state = {
    components: { ambient: true, diffuse: true, specular: true },
    ambientStrength: CONFIG.light.ambientStrength,
    sun: {
      az: CONFIG.light.sunAz,
      el: CONFIG.light.sunEl,
      intensity: CONFIG.light.sunIntensity,
      color: CONFIG.light.sunColor.slice()
    },
    point: {
      intensity: CONFIG.light.pointIntensity,
      color: CONFIG.light.pointColor.slice()
    },
    shading: 'phong',
    split: false,
    showUV: false,
    showShadowMap: false,
    shadows: {
      enabled: CONFIG.shadow.enabled,
      pointEnabled: CONFIG.shadow.pointEnabled,
      mapSize: CONFIG.shadow.mapSize,
      extent: CONFIG.shadow.extent,
      bias: CONFIG.shadow.bias,
      pcfRadius: CONFIG.shadow.pcfRadius,
      normalOffset: CONFIG.shadow.normalOffset
    },
    selectedId: CONFIG.defaultSelectedId
  };

  var cam = createCamera();
  var scene = Scene.build();

  var shadow;
  try {
    shadow = Shadow.create(gl, CONFIG.shadow);
    shadow.updatePoint(CONFIG.light.pointPos);
  } catch (e) {
    fail(e.message);
    return;
  }

  var picker = Picking.create(gl);

  var projM = mat4();
  var envTex = null;
  var probeTex = null;
  var textures = {};

  /* ======================= 6. 全局 uniform ======================= */

  function bindEnvAndShadowTextures() {
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, probeTex);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, shadow.dir.tex);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, shadow.point.tex);
  }

  function setGlobalMain(mode) {
    gl.useProgram(progMain);
    uploadMat4(U.main.uView, cam.view);
    uploadMat4(U.main.uProj, projM);
    set3f(U.main.uCameraPos, cam.eye);

    set3f(U.main.uAmbientColor, CONFIG.light.ambientColor);
    set1f(U.main.uAmbientStrength, state.ambientStrength);
    set1f(U.main.uCompAmbient, state.components.ambient ? 1 : 0);
    set1f(U.main.uCompDiffuse, state.components.diffuse ? 1 : 0);
    set1f(U.main.uCompSpecular, state.components.specular ? 1 : 0);

    set3f(U.main.uSunDir, shadow.sunDir);
    set3f(U.main.uSunColor, state.sun.color);
    set1f(U.main.uSunIntensity, state.sun.intensity);

    set3f(U.main.uPointPos, shadow.pointPos);
    set3f(U.main.uPointColor, state.point.color);
    set1f(U.main.uPointIntensity, state.point.intensity);
    set1f(U.main.uPointK1, CONFIG.light.pointAtten.k1);
    set1f(U.main.uPointK2, CONFIG.light.pointAtten.k2);

    set1f(U.main.uShadowOn, state.shadows.enabled ? 1 : 0);
    uploadMat4(U.main.uLightVP, shadow.lightVP);
    set1f(U.main.uShadowTexel, 1 / shadow.dir.size);
    set1f(U.main.uShadowBias, state.shadows.bias);
    set1f(U.main.uShadowRadius, state.shadows.pcfRadius);
    set1f(U.main.uShadowNormalOffset, state.shadows.normalOffset);

    set1f(U.main.uPointShadowOn, state.shadows.pointEnabled ? 1 : 0);
    set1f(U.main.uPointNear, CONFIG.shadow.pointNear);
    set1f(U.main.uPointFar, CONFIG.shadow.pointFar);
    set1f(U.main.uPointBias, CONFIG.shadow.pointBias);

    set1i(U.main.uShadingMode, mode === 'blinn' ? 1 : (mode === 'toon' ? 2 : 0));
    set1f(U.main.uToonSteps, 4.0);
    set1f(U.main.uDebugUV, state.showUV ? 1 : 0);
    set3f(U.main.uSelectionColor, CONFIG.colors.outline);

    set1i(U.main.uBaseMap, 0);
    set1i(U.main.uNormalMap, 1);
    set1i(U.main.uEnvMap, 2);
    set1i(U.main.uShadowMap, 3);
    set1i(U.main.uPointShadowMap, 4);
  }

  /* ======================= 7. 绘制 ======================= */

  function bindObjectTextures(mat) {
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D,
      (mat.texture && textures[mat.texture]) ? textures[mat.texture] : whiteTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D,
      (mat.normalTexture && textures[mat.normalTexture]) ? textures[mat.normalTexture] : flatNormalTex);
  }

  function drawMainObject(o, mode) {
    var m = o.material;
    var mesh = MESH[o.mesh];

    uploadMat4(U.main.uModel, o.model);
    uploadMat3(U.main.uNormalMat, o.normalMat);
    if (U.main.uUVScale) gl.uniform2f(U.main.uUVScale, o.uvScale[0], o.uvScale[1]);

    set3f(U.main.uDiffuseColor, m.color);
    set1f(U.main.uSpecular, m.specular);
    set1f(U.main.uShininess, Math.max(1, m.shininess));
    set1f(U.main.uReflectivity, m.reflectivity);
    set1f(U.main.uMetal, m.metal || 0);
    set1f(U.main.uOpacity, m.opacity === undefined ? 1 : m.opacity);
    set1f(U.main.uNormalStrength, m.normalStrength === undefined ? 1 : m.normalStrength);
    set1f(U.main.uSelected, (state.selectedId === o.id) ? 1 : 0);
    set1f(U.main.uUseTex, m.texture ? 1 : 0);
    set1f(U.main.uUseNormalMap, m.normalTexture ? 1 : 0);
    set1f(U.main.uEmissive, m.emissive || 0);
    set3f(U.main.uEmissiveColor, m.color);

    bindObjectTextures(m);
    bindMesh(mesh, [A.main.pos, A.main.nrm, A.main.uv, A.main.tan]);
    drawMesh(mesh);
  }

  function drawSky() {
    gl.useProgram(progSky);
    uploadMat4(U.sky.uView, cam.view);
    uploadMat4(U.sky.uProj, projM);
    set1f(U.sky.uScale, 80);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, envTex);
    set1i(U.sky.uEnvMap, 0);

    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.FRONT);

    bindMesh(skyMesh, [A.sky.pos]);
    drawMesh(skyMesh);

    gl.cullFace(gl.BACK);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
  }

  function drawOpaque(mode) {
    for (var i = 0; i < scene.opaque.length; i++) drawMainObject(scene.opaque[i], mode);
  }

  /** 灯泡光晕：面向摄像机的加法混合公告板（纯视觉提示，不参与光照计算） */
  function drawGlow() {
    if (state.point.intensity <= 0.01) return;
    var v = cam.view;
    gl.useProgram(progGlow);
    uploadMat4(U.glow.uView, cam.view);
    uploadMat4(U.glow.uProj, projM);
    gl.uniform3f(U.glow.uCenter, CONFIG.light.pointPos[0], CONFIG.light.pointPos[1], CONFIG.light.pointPos[2]);
    gl.uniform3f(U.glow.uRight, v[0][0], v[0][1], v[0][2]);
    gl.uniform3f(U.glow.uUp, v[1][0], v[1][1], v[1][2]);
    set1f(U.glow.uSize, 0.62);
    set3f(U.glow.uColor, state.point.color);
    set1f(U.glow.uStrength, 0.85);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.bindBuffer(gl.ARRAY_BUFFER, glowQuad.buf);
    gl.enableVertexAttribArray(A.glow.pos);
    gl.vertexAttribPointer(A.glow.pos, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);
  }

  function drawTransparent(mode) {
    if (!scene.transparent.length) return;
    gl.useProgram(progMain);            // drawGlow 切换过程序，这里切回来
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    for (var i = 0; i < scene.transparent.length; i++) drawMainObject(scene.transparent[i], mode);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  function drawOutline() {
    var o = scene.byId[state.selectedId];
    if (!o || !o.closed) return;
    if (o.material.opacity < 0.999) return;   // 透明物体不做描边外壳，改用着色器内的高亮
    var mesh = MESH[o.mesh];

    gl.useProgram(progOutline);
    uploadMat4(U.outline.uModel, o.model);
    uploadMat4(U.outline.uView, cam.view);
    uploadMat4(U.outline.uProj, projM);
    uploadMat3(U.outline.uNormalMat, o.normalMat);
    set1f(U.outline.uWidth, cam.dist * 0.0009);
    set4f(U.outline.uColor, CONFIG.colors.outline);

    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.FRONT);
    bindMesh(mesh, [A.outline.pos, A.outline.nrm]);
    drawMesh(mesh);
    gl.cullFace(gl.BACK);
  }

  function drawShadowInset() {
    gl.useProgram(progQuad);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);

    // 外框（黑色 1×1 纹理）
    set4f(U.quad.uRect, [0.708, -0.972, 0.992, -0.606]);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, blackTex);
    set1i(U.quad.uTex, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadMesh.buf);
    gl.enableVertexAttribArray(A.quad.pos);
    gl.vertexAttribPointer(A.quad.pos, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // 阴影深度图
    set4f(U.quad.uRect, [0.713, -0.967, 0.987, -0.611]);
    gl.bindTexture(gl.TEXTURE_2D, shadow.dir.debugTex);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
  }

  /* ======================= 8. 阴影两遍 ======================= */

  function drawDepthScene(lightVP) {
    gl.useProgram(progDepth);
    uploadMat4(U.depth.uLightVP, lightVP);
    for (var i = 0; i < scene.objects.length; i++) {
      var o = scene.objects[i];
      if (!o.cast) continue;
      uploadMat4(U.depth.uModel, o.model);
      var mesh = MESH[o.mesh];
      bindMesh(mesh, [A.depth.pos]);
      drawMesh(mesh);
    }
  }

  function shadowPass() {
    // 每帧重算光源矩阵（太阳方位 / 阴影范围实时可变）
    shadow.updateSun(state.sun.az, state.sun.el, state.shadows.extent);
    shadow.updatePoint(CONFIG.light.pointPos);

    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.colorMask(true, true, true, true);

    if (state.shadows.enabled) {
      shadow.beginDir();
      drawDepthScene(shadow.lightVP);
      shadow.end();
    }

    if (state.shadows.pointEnabled) {
      for (var f = 0; f < 6; f++) {
        shadow.beginPointFace(f);
        drawDepthScene(shadow.pointVP[f]);
      }
      shadow.end();
    }
  }

  /* ======================= 9. 拾取 ======================= */

  function pickAt(clientX, clientY) {
    var rect = canvas.getBoundingClientRect();
    var px = Math.floor((clientX - rect.left) / rect.width * canvas.width);
    var py = Math.floor((clientY - rect.top) / rect.height * canvas.height);

    picker.resize(canvas.width, canvas.height);

    gl.disable(gl.BLEND);
    gl.disable(gl.DITHER);
    gl.disable(gl.SCISSOR_TEST);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);

    picker.begin();
    gl.useProgram(progPick);
    uploadMat4(U.pick.uView, cam.view);
    uploadMat4(U.pick.uProj, projM);

    for (var i = 0; i < scene.pickables.length; i++) {
      var o = scene.pickables[i];
      var mesh = MESH[o.mesh];
      uploadMat4(U.pick.uModel, o.model);
      set4f(U.pick.uPickColor, Scene.pickColor(o.id));
      bindMesh(mesh, [A.pick.pos]);
      drawMesh(mesh);
    }
    picker.end();
    gl.enable(gl.DITHER);

    var id = picker.read(px, py);
    state.selectedId = scene.byId[id] ? id : 0;
    UI.sync(state, scene, cam);
    updateStatus();
  }

  /* ======================= 10. 渲染 ======================= */

  function clearFrame() {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.colorMask(true, true, true, true);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.clearColor(0.55, 0.66, 0.80, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }

  function renderScene(mode) {
    bindEnvAndShadowTextures();
    drawSky();
    setGlobalMain(mode);
    drawOpaque(mode);
    drawGlow();
    drawTransparent(mode);
    drawOutline();
  }

  /** 材质的 opacity 可以在面板里实时调整，因此每帧重新分拣不透明 / 半透明物体 */
  function refreshMaterialLists() {
    scene.opaque.length = 0;
    scene.transparent.length = 0;
    for (var i = 0; i < scene.objects.length; i++) {
      var o = scene.objects[i];
      if (o.material.opacity < 0.999) scene.transparent.push(o);
      else scene.opaque.push(o);
    }
  }

  function renderFrame() {
    resize();
    cam.update();
    projM = cam.projection(canvas.width / Math.max(1, canvas.height));
    refreshMaterialLists();

    shadowPass();
    clearFrame();

    if (state.split) {
      var right = state.shading === 'toon' ? 'toon' : 'blinn';
      var half = Math.floor(canvas.width / 2);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(0, 0, half, canvas.height);
      renderScene('phong');
      gl.scissor(half, 0, canvas.width - half, canvas.height);
      renderScene(right);
      gl.disable(gl.SCISSOR_TEST);
    } else {
      renderScene(state.shading);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.disable(gl.SCISSOR_TEST);
    if (state.showShadowMap) drawShadowInset();
    insetLabel.classList.toggle('hidden', !state.showShadowMap);
  }

  /* ======================= 11. 尺寸 / 状态栏 ======================= */

  function resize() {
    var dpr = Math.min(window.devicePixelRatio || 1, CONFIG.render.maxPixelRatio);
    var w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    var h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  }

  var fpsAcc = 0, fpsFrames = 0, fps = 0, statusTimer = 0;

  function updateStatus() {
    var obj = scene.byId[state.selectedId];
    var shadeName = { phong: 'Phong', blinn: 'Blinn-Phong', toon: 'Toon' }[state.shading];
    if (state.split) shadeName = 'Phong ⇄ ' + (state.shading === 'toon' ? 'Toon' : 'Blinn-Phong');
    var comp = (state.components.ambient ? 'A' : '·') +
               (state.components.diffuse ? 'D' : '·') +
               (state.components.specular ? 'S' : '·');
    statusEl.innerHTML =
      '选中 <b>' + (obj ? obj.name : '无') + '</b>' +
      '　·　着色 <b>' + shadeName + '</b>' +
      '　·　分量 <span class="k">' + comp + '</span>' +
      '　·　阴影 ' + (state.shadows.enabled ? '<b>' + state.shadows.mapSize + '²</b>' : '<span class="k">关</span>') +
      (state.shadows.pointEnabled ? ' + 点光' : '') +
      '　·　<span class="k">' + fps.toFixed(0) + '</span> fps';
  }

  /* ======================= 12. 交互动作 ======================= */

  function resetMaterials() {
    scene.objects.forEach(function (o) {
      var src = CONFIG.materials[o.mat];
      for (var k in src) {
        if (Array.isArray(src[k])) o.material[k] = src[k].slice();
        else o.material[k] = src[k];
      }
      o.material.texture = o.tex || null;
      o.material.normalTexture = o.normalMap || null;
      o.material.uvScale = o.uvScale || [1, 1];
    });
  }

  function resetAll() {
    state.components = { ambient: true, diffuse: true, specular: true };
    state.ambientStrength = CONFIG.light.ambientStrength;
    state.sun = {
      az: CONFIG.light.sunAz, el: CONFIG.light.sunEl,
      intensity: CONFIG.light.sunIntensity, color: CONFIG.light.sunColor.slice()
    };
    state.point = { intensity: CONFIG.light.pointIntensity, color: CONFIG.light.pointColor.slice() };
    state.shading = 'phong';
    state.split = false;
    state.showUV = false;
    state.showShadowMap = false;
    state.shadows = {
      enabled: CONFIG.shadow.enabled,
      pointEnabled: CONFIG.shadow.pointEnabled,
      mapSize: CONFIG.shadow.mapSize,
      extent: CONFIG.shadow.extent,
      bias: CONFIG.shadow.bias,
      pcfRadius: CONFIG.shadow.pcfRadius,
      normalOffset: CONFIG.shadow.normalOffset
    };
    state.selectedId = CONFIG.defaultSelectedId;
    shadow.setDirSize(state.shadows.mapSize);
    resetMaterials();
    cam.reset();
    UI.sync(state, scene, cam);
    updateStatus();
  }

  function cycleShading() {
    var order = ['phong', 'blinn', 'toon'];
    var i = order.indexOf(state.shading);
    state.shading = order[(i + 1) % order.length];
    UI.sync(state, scene, cam);
    updateStatus();
  }

  function onKey(e) {
    var k = e.key.length === 1 ? e.key.toLowerCase() : e.key;

    if (k === '1') { state.components.ambient = !state.components.ambient; }
    else if (k === '2') { state.components.diffuse = !state.components.diffuse; }
    else if (k === '3') { state.components.specular = !state.components.specular; }
    else if (k === '0') { state.components = { ambient: true, diffuse: true, specular: true }; }
    else if (k === 'p') { cycleShading(); return; }
    else if (k === ' ') { state.split = !state.split; }
    else if (k === 's') { state.shadows.enabled = !state.shadows.enabled; }
    else if (k === 'm') { state.showShadowMap = !state.showShadowMap; }
    else if (k === 'r') { resetAll(); e.preventDefault(); return; }
    else if (k === 'Escape') { state.selectedId = 0; }
    else { return; }

    UI.sync(state, scene, cam);
    updateStatus();
    e.preventDefault();
  }

  /* ======================= 13. URL 参数（截图 / 演示） =======================
   * 例：index.html?shot=1&view=still&comp=101&shadow=0&sel=4&ui=0&hud=0
   * ========================================================================== */
  function applyQuery() {
    if (Q.get('view')) cam.applyPreset(Q.get('view'));

    if (Q.has('cam')) {
      var c = Q.get('cam').split(',').map(Number);
      if (c.length === 3 && c.every(isFinite)) {
        cam.az = c[0]; cam.el = c[1]; cam.dist = c[2];
      }
    }
    if (Q.has('target')) {
      var t = Q.get('target').split(',').map(Number);
      if (t.length === 3 && t.every(isFinite)) cam.target = vec3(t[0], t[1], t[2]);
    }

    if (Q.has('comp')) {
      var s = Q.get('comp');
      state.components.ambient = s[0] === '1';
      state.components.diffuse = s[1] === '1';
      state.components.specular = s[2] === '1';
    }
    if (Q.has('amb')) state.ambientStrength = parseFloat(Q.get('amb'));

    if (Q.has('shade')) {
      var sh = Q.get('shade');
      if (sh === 'split') { state.shading = 'phong'; state.split = true; }
      else if (sh === 'phong' || sh === 'blinn' || sh === 'toon') state.shading = sh;
    }
    if (Q.has('split')) state.split = Q.get('split') !== '0';

    if (Q.has('sel')) {
      if (Q.get('sel') === 'none') state.selectedId = 0;
      else {
        var id = parseInt(Q.get('sel'), 10);
        if (scene.byId[id]) state.selectedId = id;
      }
    }

    if (Q.has('sun')) {
      var sun = Q.get('sun').split(',').map(Number);
      if (sun.length >= 2) { state.sun.az = sun[0]; state.sun.el = sun[1]; }
      if (sun.length >= 3) state.sun.intensity = sun[2];
    }
    if (Q.has('point')) state.point.intensity = parseFloat(Q.get('point'));

    if (Q.has('shadow')) state.shadows.enabled = Q.get('shadow') !== '0';
    if (Q.has('pshadow')) state.shadows.pointEnabled = Q.get('pshadow') !== '0';
    if (Q.has('map')) {
      var size = parseInt(Q.get('map'), 10);
      var maxMap = Math.min(2048, gl.getParameter(gl.MAX_TEXTURE_SIZE));
      if (size >= 256 && size <= maxMap) {
        state.shadows.mapSize = size;
        shadow.setDirSize(size);
      }
    }
    if (Q.has('extent')) state.shadows.extent = parseFloat(Q.get('extent'));
    if (Q.has('bias')) state.shadows.bias = parseFloat(Q.get('bias'));
    if (Q.has('pcf')) state.shadows.pcfRadius = parseFloat(Q.get('pcf'));
    if (Q.has('noffset')) state.shadows.normalOffset = parseFloat(Q.get('noffset'));

    if (Q.has('inset')) state.showShadowMap = Q.get('inset') !== '0';
    if (Q.has('uv')) state.showUV = Q.get('uv') !== '0';

    var matObj = scene.byId[Q.has('mat') ? parseInt(Q.get('mat'), 10) : state.selectedId];
    if (matObj && Q.has('refl')) matObj.material.reflectivity = parseFloat(Q.get('refl'));
    if (matObj && Q.has('normal')) matObj.material.normalStrength = parseFloat(Q.get('normal'));
    if (matObj && Q.has('matcolor')) matObj.material.color = UI.hexToRgb('#' + Q.get('matcolor'));

    if (Q.get('ui') === '0') panelEl.classList.add('hidden');
    if (Q.get('hud') === '0') statusEl.classList.add('hidden');
  }

  /* ======================= 14. 启动 ======================= */

  var frameNo = 0;
  var lastTime = 0;

  function frame(now) {
    requestAnimationFrame(frame);

    var dt = lastTime ? Math.min((now - lastTime) / 1000, 0.1) : 0;
    lastTime = now;

    renderFrame();

    fpsAcc += dt; fpsFrames++; statusTimer += dt;
    if (statusTimer > 0.25) {
      fps = fpsAcc > 0 ? fpsFrames / fpsAcc : 0;
      fpsAcc = 0; fpsFrames = 0; statusTimer = 0;
      updateStatus();
    }

    frameNo++;
    if (frameNo === 3) window.__READY__ = true;
  }

  applyQuery();

  Interaction.init(canvas, {
    onDrag: function (dx, dy) { cam.drag(dx, dy); },
    onZoom: function (dz) { cam.zoom(dz); },
    onPick: pickAt,
    onKey: onKey
  });

  UI.init(state, scene, cam, {
    onPreset: function (name) {
      cam.applyPreset(name);
      UI.sync(state, scene, cam);
    },
    onReset: resetAll,
    onShadowResize: function () {
      shadow.setDirSize(state.shadows.mapSize);
    }
  });

  updateStatus();

  Tex.loadAll(gl, CONFIG.textures)
    .then(function (t) {
      textures = t;
      return Tex.loadCube(gl, CONFIG.envMap);
    })
    .then(function (sky) {
      envTex = sky;
      return Tex.loadCube(gl, CONFIG.probeMap);
    })
    .then(function (cube) {
      probeTex = cube;
      // 所有采样器绑定一次（后续每帧只重绑 shadow 纹理）
      gl.useProgram(progMain);
      set1i(U.main.uBaseMap, 0);
      set1i(U.main.uNormalMap, 1);
      set1i(U.main.uEnvMap, 2);
      set1i(U.main.uShadowMap, 3);
      set1i(U.main.uPointShadowMap, 4);
      gl.useProgram(progSky);
      set1i(U.sky.uEnvMap, 0);

      loadingEl.classList.add('hidden');
      lastTime = 0;
      requestAnimationFrame(frame);
    })
    .catch(function (err) {
      fail('纹理 / 环境贴图加载失败：' + err.message +
        '\n\n请用静态服务器（http://）打开本页；直接双击 file:// 会被浏览器的跨域策略拦截。' +
        '\n例如在项目目录执行：python -m http.server 8080');
    });

  // 调试接口（控制台 / 自动化截图可用）
  window.APP = {
    state: state,
    scene: scene,
    cam: cam,
    shadow: shadow,
    pick: pickAt
  };
})();
