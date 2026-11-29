"""Build the SWARNA piece (gold chain, ruby pendant, velvet tray) and render it with Cycles.
Run: blender -b --factory-startup --python render/build_piece.py -- <out.png> [w] [h] [samples]
Everything is modelled here; no downloaded assets.
"""
import sys, math
import bpy
import bmesh
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = argv[0] if argv else "hero.png"
W = int(argv[1]) if len(argv) > 1 else 1920
H = int(argv[2]) if len(argv) > 2 else 1080
SAMPLES = int(argv[3]) if len(argv) > 3 else 128

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

def mat_gold():
    m = bpy.data.materials.new("Gold")
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (1.0, 0.72, 0.32, 1)
    b.inputs["Metallic"].default_value = 1.0
    b.inputs["Roughness"].default_value = 0.22
    b.inputs["Coat Weight"].default_value = 0.5
    b.inputs["Coat Roughness"].default_value = 0.06
    return m

def mat_ruby():
    m = bpy.data.materials.new("Ruby")
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (0.62, 0.02, 0.08, 1)
    b.inputs["Roughness"].default_value = 0.02
    b.inputs["IOR"].default_value = 1.77
    b.inputs["Transmission Weight"].default_value = 0.9
    b.inputs["Coat Weight"].default_value = 1.0
    return m

def mat_velvet():
    m = bpy.data.materials.new("Velvet")
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (0.05, 0.012, 0.025, 1)
    b.inputs["Roughness"].default_value = 0.9
    b.inputs["Sheen Weight"].default_value = 0.25
    b.inputs["Sheen Roughness"].default_value = 0.4
    return m

def mat_glass():
    m = bpy.data.materials.new("Glass")
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (0.9, 0.97, 1, 1)
    b.inputs["Roughness"].default_value = 0.03
    b.inputs["Transmission Weight"].default_value = 1.0
    b.inputs["IOR"].default_value = 1.5
    return m

GOLD, RUBY, VELVET, GLASS = mat_gold(), mat_ruby(), mat_velvet(), mat_glass()

def set_mat(obj, m):
    obj.data.materials.clear()
    obj.data.materials.append(m)
    return obj

# Velvet tray
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, -1.55))
tray = set_mat(bpy.context.object, VELVET)
tray.scale = (3.6, 2.2, 0.08)
bpy.ops.object.transform_apply(scale=True)

# Chain: a smooth curve with a round profile (bevel), so it reads as real rope-chain.
pts = []
for i in range(120):
    a = -2.6 + 5.2 * i / 119
    # Blender is Z-up: the necklace hangs in the XZ plane, facing the camera at -Y.
    pts.append((math.sin(a) * 1.25, math.cos(a * 0.5) * 0.06, -math.cos(a) * 0.82 + 0.35))
cu = bpy.data.curves.new("Chain", "CURVE")
cu.dimensions = "3D"
cu.bevel_depth = 0.022
cu.bevel_resolution = 6
sp = cu.splines.new("POLY")
sp.points.add(len(pts) - 1)
for p, c in zip(sp.points, pts):
    p.co = (c[0], c[1], c[2], 1)
chain = bpy.data.objects.new("Chain", cu)
scene.collection.objects.link(chain)
set_mat(chain, GOLD)

# Chain links: small rings placed along the curve, so it looks like linked gold.
bpy.ops.mesh.primitive_torus_add(major_radius=0.05, minor_radius=0.014, major_segments=24, minor_segments=10)
link_proto = set_mat(bpy.context.object, GOLD)
link_proto.name = "LinkProto"
for i in range(0, 120, 3):
    x, y, z = pts[i]
    nx, ny, nz = pts[min(i + 1, 119)]
    dx, dy = nx - x, ny - y
    ang = math.atan2(dy, dx)
    o = link_proto.copy() if i else link_proto
    o.data = link_proto.data
    o.location = (x, y, z)
    # Alternate ring planes so neighbouring links interlock, as in a real chain.
    o.rotation_euler = (math.pi / 2, 0, 0) if (i // 3) % 2 == 0 else (0, math.pi / 2, 0)
    if i:
        scene.collection.objects.link(o)

# Pendant: a lathe-turned drop with a bezel-set ruby.
bm = bmesh.new()
profile = []
for i in range(0, 21):
    t = i / 20
    r = math.sin(math.pi * t) * 0.28 * (1 - t * 0.45) + 0.01
    profile.append((r, 0, -t * 0.62))
verts = [bm.verts.new(p) for p in profile]
for a, b2 in zip(verts, verts[1:]):
    bm.edges.new((a, b2))
bmesh.ops.spin(bm, geom=bm.verts[:] + bm.edges[:], axis=(0, 0, 1), cent=(0, 0, 0), angle=math.tau, steps=64, use_merge=True)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
me = bpy.data.meshes.new("Pendant")
bm.to_mesh(me); bm.free()
pend = bpy.data.objects.new("Pendant", me)
scene.collection.objects.link(pend)
set_mat(pend, GOLD)
pend.location = (0, 0.0, -0.47)  # hangs from the lowest point of the chain
for p in me.polygons:
    p.use_smooth = True

bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=0.11, location=(0, -0.26, -0.62))
ruby = set_mat(bpy.context.object, RUBY)
ruby.scale = (1, 0.8, 1.25)
for p in ruby.data.polygons:
    p.use_smooth = True


# Studio lighting: a large warm key softbox, a cool rim, and a dark world.
bpy.ops.object.light_add(type="AREA", location=(2.6, -2.8, 3.0))
key = bpy.context.object; key.data.energy = 900; key.data.size = 3.0; key.data.color = (1, 0.93, 0.8)
key.rotation_euler = (math.radians(55), 0, math.radians(40))
bpy.ops.object.light_add(type="AREA", location=(-3.2, 2.4, 2.2))
rim = bpy.context.object; rim.data.energy = 350; rim.data.size = 2.0; rim.data.color = (0.7, 0.85, 1)
rim.rotation_euler = (math.radians(-60), 0, math.radians(-135))
world = bpy.data.worlds.new("Studio"); scene.world = world
world.use_nodes = True
wbg = world.node_tree.nodes["Background"]
wbg.inputs["Color"].default_value = (0.02, 0.015, 0.012, 1)
wbg.inputs["Strength"].default_value = 0.4

# Camera: product-style close lens with a soft depth of field on the pendant.
bpy.ops.object.empty_add(location=(0, -0.1, -0.35))
target = bpy.context.object
bpy.ops.object.camera_add(location=(0, -9.6, 0.6))
cam = bpy.context.object
cam.data.lens = 55
cam.data.dof.use_dof = True
cam.data.dof.focus_distance = 9.6
cam.data.dof.aperture_fstop = 4.0
track = cam.constraints.new("TRACK_TO")
track.target = target
track.track_axis = "TRACK_NEGATIVE_Z"
track.up_axis = "UP_Y"
scene.camera = cam

# Cycles, denoised, PNG output.
scene.render.engine = "CYCLES"
scene.cycles.samples = SAMPLES
scene.cycles.use_denoising = True
scene.cycles.denoiser = "OPENIMAGEDENOISE"
scene.cycles.device = "CPU"
scene.render.resolution_x = W
scene.render.resolution_y = H
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast"

# Turntable: TURN_FRAMES > 0 renders one frame per angle, all parts spinning on one pivot.
import os
TURN = int(os.environ.get("TURN_FRAMES", "0"))
if TURN:
    pivot = bpy.data.objects.new("Pivot", None)
    scene.collection.objects.link(pivot)
    for o in list(bpy.data.objects):
        if o.name in ("Pivot",) or o.type in ("CAMERA", "LIGHT", "EMPTY"):
            continue
        if o.type == "MESH" and o.location.z < -1.0:  # the velvet tray stays still
            continue
        o.parent = pivot
    frames_dir = os.path.abspath(OUT)
    os.makedirs(frames_dir, exist_ok=True)
    for f in range(TURN):
        pivot.rotation_euler.z = math.tau * f / TURN
        scene.render.filepath = os.path.join(frames_dir, f"f{f:03d}.png")
        bpy.ops.render.render(write_still=True)
        print("FRAME", f, flush=True)
    print("TURNTABLE_DONE", frames_dir)
else:
    scene.render.filepath = OUT
    bpy.ops.render.render(write_still=True)
    print("RENDERED", OUT)
