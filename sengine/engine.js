(function (global) {
  "use strict";

  class Scene {
    constructor() {
      this.objects = [];
      this.values = Object.create(null);
      this.engine = null;
      this.name = null;
    }
    newObject(object) {
      if (!(object instanceof GameObject)) object = new GameObject(object || {});
      if (object.scene === this) return object;
      if (object.scene) object.scene.deleteObject(object);
      object.scene = this;
      this.objects.push(object);
      if (this.engine) this.engine._activateObject(object);
      return object;
    }
    deleteObject(object) {
      const i = this.objects.indexOf(object);
      if (i < 0) return false;
      this.objects.splice(i, 1);
      if (this.engine) this.engine._deactivateObject(object);
      object.scene = null;
      return true;
    }
  }

  let nextObjectId = 1;
  class GameObject {
    constructor(options) {
      options = options || {};
      this.id = "object-" + nextObjectId++;
      this.name = options.name || "";
      this.x = Number(options.x) || 0;
      this.y = Number(options.y) || 0;
      this.width = Number(options.width) || 32;
      this.height = Number(options.height) || 32;
      this.angle = Number(options.angle) || 0;
      this.visible = options.visible !== false;
      this.active = options.active !== false;
      this.tags = Array.isArray(options.tags) ? options.tags.slice() : [];
      this.values = Object.assign(Object.create(null), options.values || {});
      this.color = options.color || "#4da3ff";
      this.script = options.script || "";
      this.scene = null;
      this._started = false;
      this._tasks = new Set();
    }
  }

  class InputManager {
    constructor(canvas) {
      this.canvas = canvas;
      this.keys = new Set();
      this.buttons = new Set();
      this.mouse = { x: 0, y: 0, deltaX: 0, deltaY: 0 };
      this.events = Object.create(null);
      this._handlers = {
        keydown: e => { if (!this.keys.has(e.code)) this._emit("keyDown:" + e.code, e); this.keys.add(e.code); },
        keyup: e => { this.keys.delete(e.code); this._emit("keyUp:" + e.code, e); },
        mousedown: e => { this.buttons.add(e.button); this._emit("mouseDown", e); },
        mouseup: e => { this.buttons.delete(e.button); this._emit("mouseUp", e); },
        mousemove: e => {
          const rect = canvas.getBoundingClientRect();
          const x = (e.clientX - rect.left) * canvas.width / (rect.width || canvas.width);
          const y = (e.clientY - rect.top) * canvas.height / (rect.height || canvas.height);
          this.mouse.deltaX = x - this.mouse.x; this.mouse.deltaY = y - this.mouse.y;
          this.mouse.x = x; this.mouse.y = y; this._emit("mouseMove", e);
        }
      };
      global.addEventListener("keydown", this._handlers.keydown);
      global.addEventListener("keyup", this._handlers.keyup);
      canvas.addEventListener("mousedown", this._handlers.mousedown);
      global.addEventListener("mouseup", this._handlers.mouseup);
      canvas.addEventListener("mousemove", this._handlers.mousemove);
      this.key = { isDown: code => this.isDown(code), onDown: (code, fn) => this.on("keyDown:" + code, fn), onUp: (code, fn) => this.on("keyUp:" + code, fn) };
      Object.defineProperties(this.mouse, {
        left: { enumerable: true, get: () => this.buttons.has(0) },
        middle: { enumerable: true, get: () => this.buttons.has(1) },
        right: { enumerable: true, get: () => this.buttons.has(2) }
      });
      this.mouse.onDown = fn => this.on("mouseDown", fn);
      this.mouse.onUp = fn => this.on("mouseUp", fn);
      this.mouse.onMove = fn => this.on("mouseMove", fn);
    }
    _emit(name, event) { (this.events[name] || []).slice().forEach(fn => fn(event)); }
    on(name, fn) { (this.events[name] || (this.events[name] = [])).push(fn); return () => { this.events[name] = this.events[name].filter(x => x !== fn); }; }
    isDown(code) { return this.keys.has(code); }
    destroy() {
      global.removeEventListener("keydown", this._handlers.keydown);
      global.removeEventListener("keyup", this._handlers.keyup);
      this.canvas.removeEventListener("mousedown", this._handlers.mousedown);
      global.removeEventListener("mouseup", this._handlers.mouseup);
      this.canvas.removeEventListener("mousemove", this._handlers.mousemove);
    }
  }

  class Engine {
    constructor(canvas, settings) {
      if (!canvas || typeof canvas.getContext !== "function") throw new TypeError("Engine requires a Canvas element");
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      if (!this.ctx) throw new Error("2D canvas context is unavailable");
      this.settings = Object.assign({ fps: 60, maxDelta: 100 }, settings || {});
      this.values = Object.create(null);
      this.scenes = new Map();
      this._current = null;
      this._running = false;
      this._raf = 0;
      this._lastTime = null;
      this._lastRender = 0;
      this._frameCount = 0;
      this._fpsTime = 0;
      this._colliding = new Set();
      this.time = { delta: 0, fps: 0, elapsed: 0 };
      this.input = new InputManager(canvas);
      this.objects = {
        new: object => this.scene.current ? this.scene.current.newObject(object) : false,
        delete: object => object && object.scene ? object.scene.deleteObject(object) : false,
        search: {
          all: () => this.scene.current ? this.scene.current.objects.slice() : [],
          byTag: tag => this.scene.current ? this.scene.current.objects.filter(o => o.tags.includes(tag)) : [],
          byName: name => this.scene.current ? this.scene.current.objects.filter(o => o.name === name) : [],
          byId: id => this.scene.current ? this.scene.current.objects.filter(o => o.id === id) : []
        }
      };
      this.scene = {
        get list() { return Array.from(thisEngine.scenes.keys()); },
        get current() { return thisEngine._current; },
        get values() { return thisEngine._current ? thisEngine._current.values : null; },
        new: (scene, name) => this._registerScene(scene, name, false),
        change: (scene, name) => this._registerScene(scene, name, true),
        delete: name => this._deleteScene(name)
      };
      const thisEngine = this;
      this.runtime = new ScriptRuntime(this);
    }
    _registerScene(scene, name, overwrite) {
      if (!(scene instanceof Scene) || typeof name !== "string" || !name) return false;
      if (this.scenes.has(name) && !overwrite) return false;
      if (this.scenes.has(name)) {
        const old = this.scenes.get(name);
        if (old === this._current) this._deactivateScene(old);
        old.engine = null;
      }
      scene.name = name; scene.engine = this; this.scenes.set(name, scene);
      return true;
    }
    _deleteScene(name) {
      const scene = this.scenes.get(name);
      if (!scene) return false;
      if (scene === this._current) { this._deactivateScene(scene); this._current = null; }
      scene.objects.slice().forEach(o => { this._deactivateObject(o); o.scene = null; });
      scene.objects.length = 0;
      scene.engine = null; this.scenes.delete(name); return true;
    }
    start(name) {
      if (name && !this.scenes.has(name)) throw new Error("Unknown scene: " + name);
      if (name) this._setScene(this.scenes.get(name));
      if (this._running) return this;
      this._running = true; this._lastTime = null;
      this._raf = global.requestAnimationFrame(t => this._frame(t));
      return this;
    }
    stop() { this._running = false; global.cancelAnimationFrame(this._raf); return this; }
    destroy() { this.stop(); this.input.destroy(); this.scenes.forEach(s => this._deactivateScene(s)); }
    _setScene(scene) {
      if (this._current === scene) return;
      if (this._current) this._deactivateScene(this._current);
      this._current = scene;
      if (scene) scene.objects.forEach(o => this._activateObject(o));
    }
    _activateObject(object) {
      if (object.scene !== this._current || object._started) return;
      object._started = true;
      this.runtime.startObject(object);
    }
    _deactivateObject(object) { this.runtime.cancelOwner(object); }
    _deactivateScene(scene) { scene.objects.forEach(o => this._deactivateObject(o)); }
    _frame(now) {
      if (!this._running) return;
      const dt = this._lastTime == null ? 0 : Math.min(now - this._lastTime, this.settings.maxDelta);
      this._lastTime = now;
      this.time.delta = dt; this.time.elapsed += dt;
      this._frameCount++;
      if (now - this._fpsTime >= 500) { this.time.fps = this._frameCount * 1000 / (now - this._fpsTime); this._frameCount = 0; this._fpsTime = now; }
      const interval = this.settings.fps > 0 ? 1000 / this.settings.fps : 0;
      if (!interval || now - this._lastRender >= interval) {
        this._lastRender = now;
        this._render();
        this.input.mouse.deltaX = this.input.mouse.deltaY = 0;
      }
      this._raf = global.requestAnimationFrame(t => this._frame(t));
    }
    _render() {
      const c = this.ctx, w = this.canvas.width, h = this.canvas.height;
      c.clearRect(0, 0, w, h);
      if (!this._current) return;
      const objects = this._current.objects.slice();
      objects.forEach(o => { if (o.active && o.visible) { c.save(); c.translate(o.x + o.width / 2, o.y + o.height / 2); c.rotate(o.angle * Math.PI / 180); c.fillStyle = o.color; c.fillRect(-o.width / 2, -o.height / 2, o.width, o.height); c.restore(); } });
      const colliding = new Set();
      for (let i = 0; i < objects.length; i++) for (let j = i + 1; j < objects.length; j++) {
        const a = objects[i], b = objects[j];
        if (a.active && b.active && a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y) {
          const key = a.id < b.id ? a.id + ":" + b.id : b.id + ":" + a.id;
          colliding.add(key);
          if (!this._colliding.has(key)) { this.runtime.collision(a, b); this.runtime.collision(b, a); }
        }
      }
      this._colliding = colliding;
    }
  }

  global.GameObject = GameObject;
  global.Scene = Scene;
  global.Engine = Engine;
})(window);
