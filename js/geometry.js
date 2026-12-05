/* =============================================================================
 *  geometry.js —— 只负责"算顶点"，不碰 WebGL 状态、不碰 DOM
 *
 *  每个生成函数都返回统一结构：
 *      { positions, normals, uvs, tangents, indices }
 *  其中 tangents 是沿 +u 方向的切线（法线贴图需要）；片元着色器里用
 *      B = cross(T, N)
 *  补出 +v 方向的副切线，从而把切线空间法线贴图转到世界空间。
 *
 *  坐标约定：y 轴向上。所有网格都以原点为中心（地面除外，y = 0）。
 * ========================================================================== */
(function (global) {
  'use strict';

  var Geom = {};

  /* ------------------------------ 地面 ------------------------------
   * xz 平面上的正方形，法线 +y，uv (0,0)-(1,1)。
   * 索引顺序 (0,2,1)(0,3,2) 保证从上方看是逆时针（法线朝 +y）。
   */
  Geom.plane = function (size) {
    var h = size / 2;
    return {
      positions: new Float32Array([-h, 0, -h, h, 0, -h, h, 0, h, -h, 0, h]),
      normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
      uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
      tangents: new Float32Array([1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0]),
      indices: new Uint16Array([0, 2, 1, 0, 3, 2])
    };
  };

  /* ------------------------------ 单位立方体 ------------------------------
   * 边长 1，中心在原点，6 个面各自独立的 4 个顶点（法线不共享 → 硬边）。
   */
  Geom.box = function () {
    var x = 0.5, y = 0.5, z = 0.5;
    var pos = [], nrm = [], uv = [], tan = [], idx = [];
    var face = 0;

    // origin 角点 + 切线 t + 副切线 b，满足 cross(t, b) = 面的外法线
    function quad(ox, oy, oz, tx, ty, tz, bx, by, bz, nx, ny, nz) {
      var base = face * 4;
      var corners = [[0, 0], [1, 0], [1, 1], [0, 1]];
      for (var k = 0; k < 4; k++) {
        var u = corners[k][0], v = corners[k][1];
        pos.push(ox + tx * u + bx * v, oy + ty * u + by * v, oz + tz * u + bz * v);
        nrm.push(nx, ny, nz);
        uv.push(u, v);
        tan.push(tx, ty, tz);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      face++;
    }

    quad(x, -y, z, 0, 0, -1, 0, 1, 0, 1, 0, 0);     // +X
    quad(-x, -y, -z, 0, 0, 1, 0, 1, 0, -1, 0, 0);   // -X
    quad(-x, y, z, 1, 0, 0, 0, 0, -1, 0, 1, 0);     // +Y
    quad(-x, -y, -z, 1, 0, 0, 0, 0, 1, 0, -1, 0);   // -Y
    quad(-x, -y, z, 1, 0, 0, 0, 1, 0, 0, 0, 1);     // +Z
    quad(x, -y, -z, -1, 0, 0, 0, 1, 0, 0, 0, -1);   // -Z

    return {
      positions: new Float32Array(pos),
      normals: new Float32Array(nrm),
      uvs: new Float32Array(uv),
      tangents: new Float32Array(tan),
      indices: new Uint16Array(idx)
    };
  };

  /* ------------------------------ 单位球 ------------------------------
   * phi   = π·i/lat      纬度（0 = 北极）
   * theta = 2π·j/long    经度
   * v = 1 − i/lat        ★ 北极 v = 1，与 FLIP_Y 上传配套
   */
  Geom.sphere = function (lat, long) {
    var pos = [], nrm = [], uv = [], tan = [], idx = [];
    var i, j;
    for (i = 0; i <= lat; i++) {
      var phi = Math.PI * i / lat;
      var sy = Math.cos(phi), sr = Math.sin(phi);
      for (j = 0; j <= long; j++) {
        var theta = 2 * Math.PI * j / long;
        var cx = Math.cos(theta), cz = Math.sin(theta);
        pos.push(sr * cx, sy, sr * cz);
        nrm.push(sr * cx, sy, sr * cz);
        uv.push(j / long, 1 - i / lat);
        tan.push(-cz, 0, cx);                       // dP/dθ 方向
      }
    }
    for (i = 0; i < lat; i++) {
      for (j = 0; j < long; j++) {
        var a = i * (long + 1) + j;
        var b = a + long + 1;
        idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    return {
      positions: new Float32Array(pos),
      normals: new Float32Array(nrm),
      uvs: new Float32Array(uv),
      tangents: new Float32Array(tan),
      indices: new Uint16Array(idx)
    };
  };

  /* ------------------------------ 圆环（Torus） ------------------------------
   * P(u,v) = ((R + r·cos v)·cos u, r·sin v, (R + r·cos v)·sin u)
   * u 绕大圈、v 绕管截面；uv 都归一化到 [0,1]。
   */
  Geom.torus = function (R, r, majorSeg, tubeSeg) {
    var pos = [], nrm = [], uv = [], tan = [], idx = [];
    var i, j;
    for (i = 0; i <= majorSeg; i++) {
      var u = 2 * Math.PI * i / majorSeg;
      var cu = Math.cos(u), su = Math.sin(u);
      for (j = 0; j <= tubeSeg; j++) {
        var v = 2 * Math.PI * j / tubeSeg;
        var cv = Math.cos(v), sv = Math.sin(v);
        var rad = R + r * cv;
        pos.push(rad * cu, r * sv, rad * su);
        nrm.push(cv * cu, sv, cv * su);
        uv.push(i / majorSeg, j / tubeSeg);
        tan.push(-su, 0, cu);                       // dP/du
      }
    }
    // 顶点索引布局：a = 当前 (u,v)，b = (u+1, v) —— 注意与球体的区别
    for (i = 0; i < majorSeg; i++) {
      for (j = 0; j < tubeSeg; j++) {
        var a = i * (tubeSeg + 1) + j;
        var b = a + tubeSeg + 1;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    return {
      positions: new Float32Array(pos),
      normals: new Float32Array(nrm),
      uvs: new Float32Array(uv),
      tangents: new Float32Array(tan),
      indices: new Uint16Array(idx)
    };
  };

  /* ------------------------------ 旋转曲面（Lathe） ------------------------------
   * profile: [{r, y}, ...]，从下往上一圈轮廓（r 可变，y 单调不减可不必）。
   * 法线由轮廓的局部切向 (dr, dy) 旋转得到：
   *      n_r =  dy,  n_y = −dr
   * 例如竖直的圆柱侧面 dy>0, dr=0 → n_r>0（向外）；底面 dy=0, dr>0 → n_y<0（向下）。
   * 这个规则对"外壁 → 瓶口 → 内壁"的整条闭合轮廓同样成立：内壁是从上往下走，
   * dy<0 使 n_r<0，法线自然指向瓶内。
   */
  Geom.lathe = function (profile, segments) {
    var P = profile.length;
    var pos = [], nrm = [], uv = [], tan = [], idx = [];
    var i, j;

    // 每个轮廓点的切线、法线（中心差分，端点单边差分）
    var nrm2 = [];
    for (i = 0; i < P; i++) {
      var i0 = Math.max(0, i - 1), i1 = Math.min(P - 1, i + 1);
      var dr = profile[i1].r - profile[i0].r;
      var dy = profile[i1].y - profile[i0].y;
      var len = Math.hypot(dr, dy) || 1;
      nrm2.push({ nr: dy / len, ny: -dr / len });
    }

    for (i = 0; i < P; i++) {
      var r = profile[i].r, y = profile[i].y;
      for (j = 0; j <= segments; j++) {
        var a = 2 * Math.PI * j / segments;
        var ca = Math.cos(a), sa = Math.sin(a);
        pos.push(r * ca, y, r * sa);
        nrm.push(nrm2[i].nr * ca, nrm2[i].ny, nrm2[i].nr * sa);
        uv.push(j / segments, i / (P - 1));
        tan.push(-sa, 0, ca);
      }
    }
    for (i = 0; i < P - 1; i++) {
      for (j = 0; j < segments; j++) {
        var a2 = i * (segments + 1) + j;
        var b2 = a2 + segments + 1;
        idx.push(a2, b2, a2 + 1, a2 + 1, b2, b2 + 1);
      }
    }
    return {
      positions: new Float32Array(pos),
      normals: new Float32Array(nrm),
      uvs: new Float32Array(uv),
      tangents: new Float32Array(tan),
      indices: new Uint16Array(idx)
    };
  };

  /* ------------------------------ 具体物体网格 ------------------------------ */

  /** 圆柱：底面在 y=0，顶面在 y=h，半径 r（带上下两个盖）。 */
  Geom.cylinder = function (r, h, segments) {
    return Geom.lathe([
      { r: 0, y: 0 }, { r: r, y: 0 },
      { r: r, y: h }, { r: 0, y: h }
    ], segments || 40);
  };

  /** 陶瓶：外壁 + 瓶口 + 内壁 + 内底，一条闭合轮廓转一圈。 */
  Geom.vase = function (segments) {
    return Geom.lathe([
      { r: 0.00, y: 0.00 },
      { r: 0.34, y: 0.00 },
      { r: 0.44, y: 0.10 },
      { r: 0.50, y: 0.34 },
      { r: 0.52, y: 0.62 },
      { r: 0.44, y: 0.90 },
      { r: 0.32, y: 1.10 },
      { r: 0.31, y: 1.28 },
      { r: 0.36, y: 1.40 },
      { r: 0.30, y: 1.44 },   // 瓶口
      { r: 0.24, y: 1.38 },
      { r: 0.22, y: 1.05 },
      { r: 0.18, y: 0.55 },
      { r: 0.13, y: 0.10 },
      { r: 0.00, y: 0.06 }    // 内底
    ], segments || 64);
  };

  /** 灯杆：细长圆柱。 */
  Geom.pole = function () { return Geom.cylinder(0.06, 3.0, 24); };

  /** 灯座：矮扁圆柱。 */
  Geom.lampBase = function () { return Geom.cylinder(0.28, 0.12, 32); };

  /** 灯臂：水平圆柱（网格沿 y 轴，由模型矩阵绕 z 转 90° 放平）。 */
  Geom.arm = function () { return Geom.cylinder(0.045, 0.90, 16); };

  global.Geom = Geom;
})(window);
