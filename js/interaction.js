/* =============================================================================
 *  interaction.js —— 输入：指针拖拽 / 滚轮缩放 / 键盘 / 点击拾取
 *
 *  点击与拖拽的区别：按下到抬起的位移小于 4 个 CSS 像素才算"点击"，
 *  否则视为旋转视角，避免拖拽结束时误触发拾取。
 * ========================================================================== */
(function (global) {
  'use strict';

  var Interaction = {};

  Interaction.init = function (canvas, handlers) {
    var down = false;
    var lastX = 0, lastY = 0;
    var startX = 0, startY = 0;
    var moved = 0;

    canvas.addEventListener('pointerdown', function (e) {
      if (e.button !== 0) return;
      down = true;
      lastX = startX = e.clientX;
      lastY = startY = e.clientY;
      moved = 0;
      canvas.classList.add('dragging');
      canvas.setPointerCapture(e.pointerId);
      e.preventDefault();
    });

    canvas.addEventListener('pointermove', function (e) {
      if (!down) return;
      var dx = e.clientX - lastX;
      var dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      moved += Math.abs(dx) + Math.abs(dy);
      if (handlers.onDrag) handlers.onDrag(dx, dy);
    });

    function endDrag(e) {
      if (!down) return;
      down = false;
      canvas.classList.remove('dragging');
      if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
      if (moved < 4 && handlers.onPick) handlers.onPick(e.clientX, e.clientY);
    }
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', function (e) {
      down = false;
      canvas.classList.remove('dragging');
      if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    });

    canvas.addEventListener('wheel', function (e) {
      e.preventDefault();
      if (handlers.onZoom) handlers.onZoom(e.deltaY);
    }, { passive: false });

    window.addEventListener('keydown', function (e) {
      var tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (handlers.onKey) handlers.onKey(e);
    });
  };

  global.Interaction = Interaction;
})(window);
