# Norway spruces for the Ardennes circuit: builds each tree in Blender, renders it from three sides and adds the pictures
# to the tree atlas. bpyenv/bin/python tools/trees/spruce.py <tmp dir>, then python tools/trees/addrows.py <tmp dir>
import bpy, math, random, sys, mathutils
out = sys.argv[-1]
V = mathutils.Vector
def mat(name, c, rough=.9):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Roughness'].default_value = rough
    b.inputs['Base Color'].default_value = (*c, 1); return m
def tree(seed, H, spread, bare, thin):
    rnd = random.Random(seed); vs, fs, mi = [], [], []
    def tri(a, b, c, k): n = len(vs); vs.extend([a, b, c]); fs.append((n, n + 1, n + 2)); mi.append(k)
    # trunk
    for i in range(8):
        a, b = i * math.tau / 8, (i + 1) * math.tau / 8; r = .013 * H
        tri(V((r * math.cos(a), r * math.sin(a), 0)), V((r * math.cos(b), r * math.sin(b), 0)), V((0, 0, H * .98)), 0)
    z = bare * H
    while z < H * .985:
        f = (z - bare * H) / (H * (1 - bare)); L = 1.55 * spread * H * (1 - f) ** .8 * (.55 + .45 * min(1, f * 6 + .35)) + .12
        for j in range(rnd.randint(6, 8)):
            if rnd.random() < thin: continue
            az = rnd.random() * math.tau; l = L * rnd.uniform(.72, 1.12); droop = rnd.uniform(.16, .36) * (1 - f * .8); up = .25 * f
            d = V((math.cos(az), math.sin(az), 0)); sd = V((-d.y, d.x, 0)); steps = max(4, int(l / .16)); shade = 1 if rnd.random() < .55 else 2
            P = lambda u: V((0, 0, z)) + d * l * u + V((0, 0, l * (up * u - droop * 2 * u * (1 - .55 * u))))
            for k in range(steps):
                u = (k + .5) / steps; p = P(u); w = (.16 + .4 * l * (1 - u) * min(1, u * 5 + .25)) * rnd.uniform(.6, 1.2)
                for sg in (-1, 1):   # twigs: two hanging blades each side, tips lighter
                    tip = p + sd * sg * w + d * w * .55 - V((0, 0, w * rnd.uniform(.25, .6))); b = d * .075
                    tri(p - b, p + b, tip, 3 if u > .75 and rnd.random() < .6 else shade)
                    tri(p - b * .8, p + b * .8, p + sd * sg * w * .35 - V((0, 0, .1 + w * .55)), shade)
            tri(P(.8) + sd * .05, P(.8) - sd * .05, P(1.06), 3)
        z += H * .0115 * rnd.uniform(.8, 1.25)
    m = bpy.data.meshes.new('t'); m.from_pydata(vs, [], fs); m.polygons.foreach_set('material_index', mi); return m
bpy.ops.wm.read_factory_settings(use_empty=True)
mats = [mat('bark', (.12, .075, .05)), mat('n1', (.028, .062, .026)), mat('n2', (.018, .045, .022)), mat('tip', (.055, .105, .035))]
S = bpy.context.scene; S.render.engine = 'CYCLES'; S.cycles.device = 'CPU'; S.cycles.samples = 48; S.render.film_transparent = True
S.render.resolution_x = S.render.resolution_y = 256; S.view_settings.view_transform = 'Standard'
w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.75, .85, 1, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 1.1
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 4.2; sun.data.angle = .1; S.collection.objects.link(sun)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); cam.data.type = 'ORTHO'; S.collection.objects.link(cam); S.camera = cam
KINDS = [('spruce', 24, .16, .05, 0), ('spruce', 27, .145, .10, .05), ('spruce', 21, .175, .03, 0), ('spruce', 25, .15, .06, .1),
         ('spruceTall', 29, .12, .42, .12), ('spruceTall', 31, .115, .5, .18), ('spruceTall', 27, .125, .36, .1), ('spruceS', 9, .23, .02, 0)]
for i, (kind, H, sp, bare, thin) in enumerate(KINDS):
    me = tree(40 + i, H, sp, bare, thin); [me.materials.append(m) for m in mats]; ob = bpy.data.objects.new('t', me); S.collection.objects.link(ob)
    size = H * 1.04 + .3
    for k in range(3):
        a = k * math.pi / 3   # plane k of the game's crossed planes: x' = cos a, z' = -sin a (game z is -y here)
        n = V((math.sin(a), -math.cos(a), 0)); cam.data.ortho_scale = size; cam.location = n * 60 + V((0, 0, size / 2 - .3))
        cam.rotation_euler = (-n).to_track_quat('-Z', 'Y').to_euler(); L = (n * .55 + V((-n.y, n.x, 0)) * .45 + V((0, 0, 1.25)))
        sun.rotation_euler = L.to_track_quat('Z', 'Y').to_euler(); S.render.filepath = f'{out}/{i}_{k}.png'; bpy.ops.render.render(write_still=True)
    print(kind, size, len(me.polygons), flush=True); bpy.data.objects.remove(ob)
import json; json.dump([[k, H * 1.04 + .3] for k, H, *_ in KINDS], open(out + '/kinds.json', 'w'))
