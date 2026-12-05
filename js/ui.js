/* =============================================================================
 *  ui.js —— 参数面板 DOM ↔ 状态对象
 *
 *  单向数据流：控件事件只改 state / 选中物体的 material，渲染循环每帧读取；
 *  键盘 / 拾取改变状态后调用 UI.sync() 把值刷回控件。
 * ========================================================================== */
(function (global) {
  'use strict';

  var UI = {};

  function $(id) { return document.getElementById(id); }

  function hexToRgb(hex) {
    var v = parseInt(hex.slice(1), 16);
    return [(v >> 16 & 255) / 255, (v >> 8 & 255) / 255, (v & 255) / 255];
  }

  function rgbToHex(c) {
    function b(x) { return Math.max(0, Math.min(255, Math.round(x * 255))); }
    var v = (b(c[0]) << 16) | (b(c[1]) << 8) | b(c[2]);
    return '#' + ('000000' + v.toString(16)).slice(-6);
  }

  var SHADE_NAMES = { phong: 'Phong', blinn: 'Blinn-Phong', toon: 'Toon' };

  UI.init = function (state, scene, cam, actions) {
    var el = {
      preset: $('ctl-preset'),
      sel: $('val-sel'),
      amb: $('ctl-amb'), diff: $('ctl-diff'), spec: $('ctl-spec'),
      ambient: $('ctl-ambient'), vAmbient: $('val-ambient'),
      sunAz: $('ctl-sun-az'), vSunAz: $('val-sun-az'),
      sunEl: $('ctl-sun-el'), vSunEl: $('val-sun-el'),
      sunInt: $('ctl-sun-int'), vSunInt: $('val-sun-int'),
      sunColor: $('ctl-sun-color'),
      pointInt: $('ctl-point-int'), vPointInt: $('val-point-int'),
      pointColor: $('ctl-point-color'),
      matName: $('ctl-mat-name'),
      matColor: $('ctl-mat-color'),
      matSpec: $('ctl-mat-spec'), vMatSpec: $('val-mat-spec'),
      matShine: $('ctl-mat-shine'), vMatShine: $('val-mat-shine'),
      matRefl: $('ctl-mat-refl'), vMatRefl: $('val-mat-refl'),
      matNormal: $('ctl-mat-normal'), vMatNormal: $('val-mat-normal'),
      matOpacity: $('ctl-mat-opacity'), vMatOpacity: $('val-mat-opacity'),
      shadow: $('ctl-shadow'), pshadow: $('ctl-pshadow'),
      mapSize: $('ctl-map-size'),
      extent: $('ctl-extent'), vExtent: $('val-extent'),
      bias: $('ctl-bias'), vBias: $('val-bias'),
      pcf: $('ctl-pcf'), vPcf: $('val-pcf'),
      noffset: $('ctl-noffset'), vNoffset: $('val-noffset'),
      inset: $('ctl-inset'),
      shadeRadios: document.querySelectorAll('input[name="shade"]'),
      split: $('ctl-split'),
      uv: $('ctl-uv'),
      reset: $('ctl-reset'),
      splitLabels: $('split-labels'),
      splitRight: $('split-right')
    };

    function selectedMaterial() {
      var obj = scene.byId[state.selectedId];
      return obj ? obj.material : null;
    }

    /* ---------------- 场景 / 视角 ---------------- */
    el.preset.addEventListener('change', function () {
      if (actions.onPreset) actions.onPreset(el.preset.value);
    });
    el.reset.addEventListener('click', function () {
      if (actions.onReset) actions.onReset();
    });

    /* ---------------- 三个分量 ---------------- */
    el.amb.addEventListener('change', function () { state.components.ambient = el.amb.checked; });
    el.diff.addEventListener('change', function () { state.components.diffuse = el.diff.checked; });
    el.spec.addEventListener('change', function () { state.components.specular = el.spec.checked; });
    el.ambient.addEventListener('input', function () {
      state.ambientStrength = parseFloat(el.ambient.value);
      el.vAmbient.textContent = state.ambientStrength.toFixed(2);
    });

    /* ---------------- 光源 ---------------- */
    el.sunAz.addEventListener('input', function () {
      state.sun.az = parseFloat(el.sunAz.value);
      el.vSunAz.textContent = state.sun.az.toFixed(0) + '°';
    });
    el.sunEl.addEventListener('input', function () {
      state.sun.el = parseFloat(el.sunEl.value);
      el.vSunEl.textContent = state.sun.el.toFixed(0) + '°';
    });
    el.sunInt.addEventListener('input', function () {
      state.sun.intensity = parseFloat(el.sunInt.value);
      el.vSunInt.textContent = state.sun.intensity.toFixed(2);
    });
    el.sunColor.addEventListener('input', function () {
      state.sun.color = hexToRgb(el.sunColor.value);
    });
    el.pointInt.addEventListener('input', function () {
      state.point.intensity = parseFloat(el.pointInt.value);
      el.vPointInt.textContent = state.point.intensity.toFixed(1);
    });
    el.pointColor.addEventListener('input', function () {
      state.point.color = hexToRgb(el.pointColor.value);
    });

    /* ---------------- 材质（选中物体） ---------------- */
    el.matColor.addEventListener('input', function () {
      var m = selectedMaterial();
      if (m) m.color = hexToRgb(el.matColor.value);
    });
    el.matSpec.addEventListener('input', function () {
      var m = selectedMaterial();
      if (!m) return;
      m.specular = parseFloat(el.matSpec.value);
      el.vMatSpec.textContent = m.specular.toFixed(2);
    });
    el.matShine.addEventListener('input', function () {
      var m = selectedMaterial();
      if (!m) return;
      m.shininess = parseFloat(el.matShine.value);
      el.vMatShine.textContent = m.shininess.toFixed(0);
    });
    el.matRefl.addEventListener('input', function () {
      var m = selectedMaterial();
      if (!m) return;
      m.reflectivity = parseFloat(el.matRefl.value);
      el.vMatRefl.textContent = m.reflectivity.toFixed(2);
    });
    el.matNormal.addEventListener('input', function () {
      var m = selectedMaterial();
      if (!m) return;
      m.normalStrength = parseFloat(el.matNormal.value);
      el.vMatNormal.textContent = m.normalStrength.toFixed(2);
    });
    el.matOpacity.addEventListener('input', function () {
      var m = selectedMaterial();
      if (!m) return;
      m.opacity = parseFloat(el.matOpacity.value);
      el.vMatOpacity.textContent = m.opacity.toFixed(2);
    });

    /* ---------------- 阴影 ---------------- */
    el.shadow.addEventListener('change', function () { state.shadows.enabled = el.shadow.checked; });
    el.pshadow.addEventListener('change', function () { state.shadows.pointEnabled = el.pshadow.checked; });
    el.mapSize.addEventListener('change', function () {
      state.shadows.mapSize = parseInt(el.mapSize.value, 10);
      if (actions.onShadowResize) actions.onShadowResize();
    });
    el.extent.addEventListener('input', function () {
      state.shadows.extent = parseFloat(el.extent.value);
      el.vExtent.textContent = state.shadows.extent.toFixed(1);
    });
    el.bias.addEventListener('input', function () {
      state.shadows.bias = parseFloat(el.bias.value);
      el.vBias.textContent = state.shadows.bias.toFixed(4);
    });
    el.pcf.addEventListener('input', function () {
      state.shadows.pcfRadius = parseFloat(el.pcf.value);
      el.vPcf.textContent = state.shadows.pcfRadius.toFixed(1);
    });
    el.noffset.addEventListener('input', function () {
      state.shadows.normalOffset = parseFloat(el.noffset.value);
      el.vNoffset.textContent = state.shadows.normalOffset.toFixed(3);
    });
    el.inset.addEventListener('change', function () { state.showShadowMap = el.inset.checked; });

    /* ---------------- 着色模型 ---------------- */
    Array.prototype.forEach.call(el.shadeRadios, function (r) {
      r.addEventListener('change', function () {
        if (r.checked) {
          state.shading = r.value;
          UI.syncSplit(state, el);
        }
      });
    });
    el.split.addEventListener('change', function () {
      state.split = el.split.checked;
      UI.syncSplit(state, el);
    });

    /* ---------------- 显示 ---------------- */
    el.uv.addEventListener('change', function () { state.showUV = el.uv.checked; });

    UI._el = el;
    UI.sync(state, scene, cam);
  };

  /** 分屏标签：左边固定 Phong，右边随着色模型变化 */
  UI.syncSplit = function (state, el) {
    el = el || UI._el;
    var right = state.shading === 'toon' ? 'toon' : 'blinn';
    el.split.checked = state.split;
    if (state.split) {
      el.splitLabels.classList.remove('hidden');
      el.splitRight.textContent = SHADE_NAMES[right];
    } else {
      el.splitLabels.classList.add('hidden');
    }
  };

  /** 把选中物体的材质刷到材质面板 */
  UI.syncMaterial = function (state, scene) {
    var el = UI._el;
    if (!el) return;
    var obj = scene.byId[state.selectedId];
    if (!obj) {
      el.matName.textContent = '（未选中）';
      el.sel.textContent = '无';
      return;
    }
    var m = obj.material;
    el.matName.textContent = obj.name;
    el.sel.textContent = obj.name;
    el.matColor.value = rgbToHex(m.color);
    el.matSpec.value = m.specular;
    el.vMatSpec.textContent = m.specular.toFixed(2);
    el.matShine.value = m.shininess;
    el.vMatShine.textContent = m.shininess.toFixed(0);
    el.matRefl.value = m.reflectivity;
    el.vMatRefl.textContent = m.reflectivity.toFixed(2);
    el.matNormal.value = m.normalStrength;
    el.vMatNormal.textContent = m.normalStrength.toFixed(2);
    el.matOpacity.value = m.opacity;
    el.vMatOpacity.textContent = m.opacity.toFixed(2);
  };

  /** 全量同步（键盘 / 重置 / 拾取后调用） */
  UI.sync = function (state, scene, cam) {
    var el = UI._el;
    if (!el) return;

    if (cam && cam.presetName) el.preset.value = cam.presetName;

    el.amb.checked = state.components.ambient;
    el.diff.checked = state.components.diffuse;
    el.spec.checked = state.components.specular;
    el.ambient.value = state.ambientStrength;
    el.vAmbient.textContent = state.ambientStrength.toFixed(2);

    el.sunAz.value = state.sun.az;
    el.vSunAz.textContent = state.sun.az.toFixed(0) + '°';
    el.sunEl.value = state.sun.el;
    el.vSunEl.textContent = state.sun.el.toFixed(0) + '°';
    el.sunInt.value = state.sun.intensity;
    el.vSunInt.textContent = state.sun.intensity.toFixed(2);
    el.sunColor.value = rgbToHex(state.sun.color);

    el.pointInt.value = state.point.intensity;
    el.vPointInt.textContent = state.point.intensity.toFixed(1);
    el.pointColor.value = rgbToHex(state.point.color);

    el.shadow.checked = state.shadows.enabled;
    el.pshadow.checked = state.shadows.pointEnabled;
    el.mapSize.value = String(state.shadows.mapSize);
    el.extent.value = state.shadows.extent;
    el.vExtent.textContent = state.shadows.extent.toFixed(1);
    el.bias.value = state.shadows.bias;
    el.vBias.textContent = state.shadows.bias.toFixed(4);
    el.pcf.value = state.shadows.pcfRadius;
    el.vPcf.textContent = state.shadows.pcfRadius.toFixed(1);
    el.noffset.value = state.shadows.normalOffset;
    el.vNoffset.textContent = state.shadows.normalOffset.toFixed(3);
    el.inset.checked = state.showShadowMap;

    Array.prototype.forEach.call(el.shadeRadios, function (r) {
      r.checked = (r.value === state.shading);
    });
    el.split.checked = state.split;
    UI.syncSplit(state, el);

    el.uv.checked = state.showUV;

    UI.syncMaterial(state, scene);
  };

  UI.rgbToHex = rgbToHex;
  UI.hexToRgb = hexToRgb;

  global.UI = UI;
})(window);
