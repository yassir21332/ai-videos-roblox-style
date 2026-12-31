# Rules for scene code (sent to Gemini on every run)

Each scene's "code" is the BODY of `function (R, THREE)`. It builds the scene and MUST `return function update(t, p) {...}`.
t = seconds in scene, p = progress 0..1.

## Hard rules
- Plain JavaScript. No import, require, export, fetch, DOM, window, textures from URLs, async.
- No Math.random (use R.rand()). No Date.
- Never create renderer, lights for the sun, ground or composer: they exist already.
- Create objects in build, only MOVE them in update. No `new` inside update.
- Only use the API below and core THREE classes. Never invent methods.
- Max 40 objects. Under 90 lines. Keep the subject in the center: camera sees x -4..4, y 0..9 (vertical 9:16).
- Every scene must visibly show what its narration says, and something must move.

## API
- R.scene, R.camera
- R.character({shirt, pants, skin, x, z}) -> {group, bones:{torso, head, armL, armR, legL, legR}} Roblox blocky character, faces +z. Already added.
- R.walk(char, t, speed)
- R.block(w, h, d, color, x, y, z) -> Mesh (added)
- R.neon(color, x, y, z, size) -> glowing Mesh (emissive bloom)
- R.terrain(size, height, lowColor, highColor) -> Mesh, editable mesh + vertex colors (added)
- R.editMesh(mesh, (v, i) => { v.y += 1 })  changes vertices (v is a THREE.Vector3)
- R.cloth(w, h, color, x, y, z, wind) -> {mesh, step(t)}  top edge pinned; call step(t) in update
- R.mirror(w, d, x, y, z) -> planar reflection floor
- R.CFrame(x, y, z).angles(rx, ry, rz).apply(obj)
- R.point(x, y, z) -> Vector3
- R.pointLight(color, intensity, x, y, z)
- R.lookAt(obj, target)  target = Vector3 or object
- R.ease(p, style)  style: Linear, Sine, Quad, Back, Bounce, Elastic (Out direction)
- R.tween(a, b, p, style) -> number
