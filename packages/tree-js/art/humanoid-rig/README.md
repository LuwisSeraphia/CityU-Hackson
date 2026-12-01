# LiuKanshan humanoid rig

The original open project is preserved in `LiuKanshan_original_backup.blend`.
`LiuKanshan_rigged.blend` is the editable result, including hidden original objects.
`LiuKanshan_rigged.glb` contains only the new character and its humanoid rig.

## Geometry and bindings

The inspected character had seven visible mesh objects, plus the original rig and
hidden backup meshes. Head, face, and torso were one welded island. Each leg
contained its foot. Each original hand had two disconnected islands. Those incomplete source hands
remain archived; the new hand revision replaces them with complete closed meshes.

The result has 16 meshes and 19 bones. Original surface coordinates, UVs, and
material datablocks are preserved; only cut boundaries receive new faces using
existing materials. Surface normals are transferred from the source meshes to
avoid visible shading seams at the cuts. The latest revision rebuilds the arms and hands at the user’s request; previous
arm/hand geometry is preserved in the hidden `Previous Incomplete Hands` collection. All preexisting objects remain in the blend as hidden backups.

Nine rigid meshes use bone parenting: body, head, eyes, nose, hands, and feet.
Seven meshes use explicit normalized weights: both arms, both legs, the neck
transition, and two short ankle transition bands. The ankle and neck bands use
the original surface, allowing adjacent rigid parts to rotate without exposing
an open cut. Arm and leg object names refer to their anatomical chains; each
continuous arm/leg mesh is weighted across its upper and lower bones.

The required hierarchy is preserved. Lower-arm and hand bones extend the minimum
specification for future locomotion and arm articulation. Left is character +X.
Blender coordinates are Z-up, -Y-forward; the exported GLB is Y-up, +Z-forward.
The character height remains approximately 1.122 scene units.

## Validation

`rig_test.py` checks:

- Exact symmetric 19-bone hierarchy and valid bone references.
- Normalized weights and unchanged object origins at rest.
- Spine, independent head, both arms, both knees, both feet, combined hierarchy.
- Rigid-part geometry matches its bone transform within 1e-5 scene units.
- Root motion propagates to every mesh within 1e-5 scene units.

Seven pose screenshots are in `previews/05-*.png`. Initial inspection, separation,
skeleton, binding, and final exported scene previews are also supplied. JSON files
record the original object transforms, geometry islands, bones, bindings, test
results, and exported asset validation.

`verify_glb.mjs` loads the actual exported geometry and animation using the
repository's Three.js `GLTFLoader`, tests the same poses with `AnimationMixer`,
checks skin weights and node hierarchy, and verifies independent skeleton cloning.
This Node test removes materials in memory because Node has no browser image
decoder. The delivered GLB retains its three embedded images. Texture rendering
was visually inspected in Blender, not a browser. The source material produces a
glTF sampler warning because several source image nodes share a texture; its
material graph was preserved rather than redesigned.

`Rig_Test` is a 14-second diagnostic clip, neutral between its seven test poses.
Press Space in Blender to play it. Walk, run, and jump production clips, IK
controls, physics, and AI motion logic are not included; the named FK hierarchy
is ready for authoring those motions or controlling bones in Three.js.

## Reproduce

Run from the repository root:

```sh
/Applications/Blender.app/Contents/MacOS/Blender --background \
  packages/tree-js/art/humanoid-rig/LiuKanshan_original_backup.blend \
  --python packages/tree-js/art/humanoid-rig/create_rig.py

node packages/tree-js/art/humanoid-rig/verify_glb.mjs
```

Set `LIUKANSHAN_RIG_OUTPUT=/absolute/output/directory` to write a separate rebuild.
The complete pipeline has been independently run from the saved original backup.
GPU pose screenshots are created when the test runs in a Blender GUI; background
rebuilds skip screenshot creation. The scripts fail if a new humanoid collection
already exists, to avoid silently replacing a user's edits.

In Three.js, load the GLB with `GLTFLoader`, play `gltf.animations[0]` with
`AnimationMixer`, and use `SkeletonUtils.clone(gltf.scene)` for each independent
character. For direct bone control, look up names such as `Head`,
`LeftUpperArm`, `LeftLowerLeg`, and `Root`. Stop mixer playback before applying
manual rotations to the same bones.

## Complete hand revision

`rebuild_hands.py` is now part of the `create_rig.py` pipeline. It creates mirrored
closed cartoon hands with a palm, four fingers, thumb, and fused wrist. Each hand
is a single manifold island without open boundaries. The smooth replacement
arms retain elbow weights and blend into the hand bone at the wrist. The
existing 19-bone hierarchy is unchanged; fingers are complete geometry but are
not individually articulated. Both hands follow their corresponding hand bones.

`LiuKanshan_before_hand_rebuild.blend` preserves the project before this revision.
`hand_rebuild_report.json` records topology checks, and `wrist_test_report.json`
records the additional wrist rotation test. See `previews/09-hand-closeup.png`.
