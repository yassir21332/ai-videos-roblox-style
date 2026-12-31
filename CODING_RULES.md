# Rules for scene code (sent to Gemini on every run)

Each scene's "code" is the BODY of `function (R, THREE)`. It builds the scene and MUST `return function update(t, p) {...}`.
t = seconds in scene, p = progress 0..1.

## Hard rules
- Plain JavaScript. No import, require, export, fetch, DOM, window, textures from URLs, async.
- No Math.random (use R.rand()). No Date.
- The world ALREADY EXISTS: sky, sun, lights, fog, detailed ground, grass, rocks, trees, ruins. Never create ground, sky, sun or terrain, and never a renderer or composer.
- Create objects in build, only MOVE them in update. No `new` inside update.
- Only use the API below and core THREE classes. Never invent methods.
- Max 40 objects. Under 90 lines. Camera sees about x -4..4, y 0..9 at z=0 (vertical 9:16).
- Every scene must show what its narration says, and characters and camera must move.

## Look
- Roblox style only. People = R.character. Monsters = R.monster. Never build them from blocks.
- Hero: same shirt, pants and hair colors in every scene. Mockers: other colors.
- Hero powers: R.aura and R.sword.
- Camera: move R.camera.position, then call R.camera.lookAt(x, y, z) in update. Use close-ups, low angles, orbits. For shake use Math.sin(t*40)*0.1.

## API
- R.scene, R.camera
- R.character({shirt, pants, skin, hair, x, z}) -> {group, bones:{torso, head, armL, armR, legL, legR}} about 5.5 tall, faces +z. Already added.
- R.monster({color, eyes, x, z, scale}) -> {group, bones:{torso, head, armL, armR}} about 9 tall at scale 1, faces +z. Already added.
- R.sword(char, color) -> glowing sword in the right hand. Swing with char.bones.armR.rotation.x (-2.5 raised, 0 down).
- R.aura(char, color) -> {step(t), light}  call step(t) in update
- R.walk(char, t, speed)
- R.block(w, h, d, color, x, y, z) -> Mesh, for small props only
- R.neon(color, x, y, z, size) -> glowing Mesh
- R.editMesh(mesh, (v, i) => { v.y += 1 })
- R.cloth(w, h, color, x, y, z, wind) -> {mesh, step(t)}
- R.CFrame(x, y, z).angles(rx, ry, rz).apply(obj)
- R.point(x, y, z) -> Vector3
- R.pointLight(color, intensity 20..80, x, y, z)
- R.lookAt(obj, target)
- R.ease(p, style)  style: Linear, Sine, Quad, Back, Bounce, Elastic
- R.tween(a, b, p, style) -> number
