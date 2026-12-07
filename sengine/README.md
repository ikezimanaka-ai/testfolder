# SEngine MVP

A small browser 2D engine using Canvas and classic scripts (no `import`/`export`).

## Run the demo

Open `demo/index.html` in a browser. Use the arrow keys to move the blue Player into the red Enemy. Each new contact removes 10 HP.

For browsers that restrict local scripts, serve this folder from any static HTTP server and open `/demo/`.

## Include in a page

Load the runtime before the engine, then construct scenes and objects from the globals:

```html
<script src="script-runtime.js"></script>
<script src="engine.js"></script>
<canvas id="game" width="800" height="450"></canvas>
<script>
  const engine = new Engine(document.querySelector("canvas"), { fps: 60 });
  const scene = new Scene();
  scene.newObject(new GameObject({ x: 20, y: 20, color: "tomato" }));
  engine.scene.new(scene, "main");
  engine.start("main");
</script>
```

## Script example

Pass Script source as the `script` option to `GameObject`. Scripts support `onStart`, `onCollision(target)`, functions, `IF`/`ELSE`, `repeat`, `INFREPEAT`, `DO { ... } WHILE (...)`, `break`, `continue`, `return`, and `wait(milliseconds)`. Script calls such as `wait myFunction()` wait for that function Task; ordinary function calls start a separate Task.

```js
onStart {
  self.values.hp = 100
  INFREPEAT {
    IF (INPUT.key.isDown("ArrowRight")) { move.x(0.1 * dt) }
    wait(16)
  }
}
```

## Core API

- `engine.scene.new(scene, name)`, `change(scene, name)`, `delete(name)`, `list`, `current`, `values`
- `scene.newObject(object)`, `scene.deleteObject(object)`, `scene.objects`, `scene.values`
- `engine.objects.new/delete/search.{all,byTag,byName,byId}`
- `engine.values`, `engine.time.{delta,fps,elapsed}`, `engine.settings.fps`
- `engine.input.key.isDown(code)`, `engine.input.mouse` (coordinates, deltas, button set)

Objects draw as rotated colored rectangles. Collision uses axis-aligned rectangle bounds and fires `onCollision` once when a contact begins. `active` disables updates/collision; `visible` only controls drawing. Removing an object or leaving its scene cancels its owned Tasks. Returning to a scene keeps object state and does not rerun `onStart`.
