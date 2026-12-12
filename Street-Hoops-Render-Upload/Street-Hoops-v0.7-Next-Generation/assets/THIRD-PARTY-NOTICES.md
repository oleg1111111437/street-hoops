# Street Hoops athlete — source and permissions

This model is an initial production asset candidate, not an assertion of AAA quality.

## Provenance

- Generator: Ara 3D Gen CLI 0.28.0, downloaded from the npm registry (official package `ara3d`). The published SHA512 integrity of the tarball was checked before execution.
- Generator repository: https://github.com/olatunde85/3d-gen
- Source preset: The Basketball Player. The exact modified authoring parameters are in `athlete.params.json`. White fabrics allow the game to apply team colors without changing the skin or eye textures. Jersey number is 7.
- Source data archive: `ara3d-data-148b8dc2f639.zip`, SHA256 `148b8dc2f63977d4f9264d190b672499e2fa9a75ba4dd8ffa1cc68de5fdcfe5d`.
- Direct data download: https://github.com/olatunde85/3d-gen/releases/download/cli-data/ara3d-data-148b8dc2f639.zip
- The converter applies the same 0.9711261958164679 coordinate scale to mesh positions, facial morph displacements, bone translations, translation animation channels and inverse-bind translations. The resulting mesh bounds are 1.95 metres high. Gameplay dimensions and attributes are unaffected by this authoring normalization.

## Asset permissions

MakeHuman core mesh, morph targets, core skin, eyes, eyebrows, eyelashes, teeth and tongue use CC0 1.0. The official permission statement covers core assets and derivatives:
https://www.makehumancommunity.org/about/license.html
https://www.makehumancommunity.org/makehuman/faq/can_i_sell_models_created_with_makehuman.html

Ara's generated basketball jersey, shorts, sneakers, buzz hairstyle and procedural surface details come from its MIT-licensed generator, whose author explicitly permits commercial and non-commercial use of exports. The export's notices and generator's full MIT notice are included separately as `ARA_EXPORT_LICENSE.txt`, `ARA_ASSETS_LICENSE.txt` and `ARA_CODE_LICENSE.txt`.
https://github.com/olatunde85/3d-gen/blob/main/LICENSE
https://github.com/olatunde85/3d-gen/blob/main/scripts/ASSETS_LICENSE.txt

The selected locomotion captures derive from the CMU Graphics Lab Motion Capture Database. Its terms permit use in commercial and non-commercial products; selling the underlying motion data as a standalone product is prohibited, including converted versions. The game should retain that distinction in its third-party notices.
https://mocap.cs.cmu.edu/

Acknowledgment: The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217.

The source takes declared by Ara are `07_01` (walk), `09_01` (run), and `41_02` (right strafe; left is mirrored). `Walk backwards` is derived from the recorded CMU walk: the clip plays backwards and reverses the root travel. Both strafe clips also include an authored minus-six-degree upper-body correction and forward gaze. `Idle` is authored procedural breathing, not recorded motion capture. No Mixamo account, paid asset, Rocketbox research-only model or unverified third-party model is used.

These distinctions were checked in the source at the npm package's exact gitHead, `fefb2e77be8b9d60e09229896247f347c3ece270`:
https://github.com/olatunde85/3d-gen/blob/fefb2e77be8b9d60e09229896247f347c3ece270/src/core/anim/clips/recorded.ts
https://github.com/olatunde85/3d-gen/blob/fefb2e77be8b9d60e09229896247f347c3ece270/src/core/anim/clips/basic.ts
https://github.com/olatunde85/3d-gen/blob/fefb2e77be8b9d60e09229896247f347c3ece270/scripts/mocap-takes.ts

## Street Hoops authoring corrections

The original normalized high GLB remains available as the source checkpoint. The corrected runtime candidate remaps sleeveless jersey weights away from the upper arms, head, neck and thighs onto the original torso and clavicle bones. The clavicle contribution is introduced smoothly near the straps and capped at 35 percent; the shirt still bends through multiple torso bones. All sneaker pieces use their corresponding Foot bone only, consistent with the generator's rigid-shoe intent. These corrections preserve the mesh positions, UVs and materials.

The repaired candidate also restores 1,900 original Skin triangles (949 vertices including UV seams) that the generator's static jersey mask removed. The reference is the exact same authored character with `top: "none"`, while the shorts and shoes remain. All existing body triangles, the skeleton and its bind matrices match the reference. This adds the original torso surface beneath the moving garment, without changing body dimensions or expanding the shirt. Facial morph targets remain in the GLB.

The final fitted candidate adds a continuous torso-weight transition for 750 chest-skin vertices so the closed chest surface stays beneath the sleeveless jersey when the arms rise. It clips the jersey hem at 1.202 metres, within the original waistband, and tucks its final 30 millimetres inward by up to 12 millimetres. This removes no body triangles and changes neither the shoes nor the skeleton/clips. The rest-pose body shape and gameplay dimensions remain unchanged. The high model has 64,705 triangles and the low model has 16,000.

The low LOD is authored with Blender 4.3.2 and retains the same skeleton, materials, texture indexes and clips. It shares those resources with the high model. The texture budget preserves the 2048-pixel skin map and 512-pixel garment/shoe maps; smaller face, eye, teeth and tongue features use 512, 256, 256 and 128-pixel maps respectively. The portable authoring kit includes the pinned source-export helper plus `correct-athlete-skinning.py`, `restore-athlete-torso.py`, `fit-athlete-clothes.py`, `convert-athlete.py`, `build-athlete-lod.py` and `optimize-athlete-textures.py`. Its README describes recreation from the two parameter JSON files without committing source GLBs, generator code or caches. Its audit files contain exact checksums and data counts.

## Actual data checks

`audit.json` records actual source and normalized checksums, vertex and triangle counts, skin-weight validity and bind-matrix verification. The self-contained GLB includes 34 facial morph targets; the embedded runtime module deliberately omits morph data until the renderer supports it. The model includes fingers, jaw and eye bones, but their existence does not prove that the game animates them correctly. The six clips are locomotion only: no basketball dribble, shot, dunk, landing or contact capture is claimed.

The Blender images are asset-review renders, not screenshots of the game's renderer. They establish that this file imports and its chosen pose can render. They do not prove in-game performance, Windows support, clipping-free clothes in all game poses, or correct hand-to-ball synchronization.
