"""Extract cab fronts and roof profiles from the credited Vinish.Dev GLBs."""
import math
import runpy
import sys
from pathlib import Path

helpers = runpy.run_path(str(Path(__file__).with_name('prepare-model.py')))
read_glb, accessor, Kit = (helpers[name] for name in ('read_glb', 'accessor', 'Kit'))
fronts = {'vintage': (7.83, .78, [.67, .51, .30], [.39, .026, .023]),
          'express': (9.56, 1.40, [.10, .19, .29], [.047, .085, .14])}
front_materials = {'Frame_Dark', 'Skirt', 'Roof', 'Steel', 'Alu', 'Chrome', 'Seal', 'Frit', 'Glass', 'Lamp_Glow'}


def clip(polygon, axis, bound, keep_above):
    output = []
    for a, b in zip(polygon, polygon[1:] + polygon[:1]):
        keep_a = (a[axis] >= bound) if keep_above else (a[axis] <= bound)
        keep_b = (b[axis] >= bound) if keep_above else (b[axis] <= bound)
        if keep_a:
            output.append(a)
        if keep_a != keep_b:
            t = (bound - a[axis]) / (b[axis] - a[axis])
            output.append(tuple(i + (j - i) * t for i, j in zip(a, b)))
    return output


def extract_mesh(kit, name, material, vertices, triangles, bounds, pivot, stretch=1):
    positions, normals, indices, mapped = [], [], [], {}
    for triangle in triangles:
        polygon = [vertices[i] for i in triangle]
        for axis, bound, above in bounds:
            if not polygon:
                break
            polygon = clip(polygon, axis, bound, above)
        for i in range(1, len(polygon) - 1):
            for x, y, z, nx, ny, nz in (polygon[0], polygon[i], polygon[i + 1]):
                position = (-x * 1.037, y, (pivot - z) / stretch)
                direction = (-nx / 1.037, ny, -nz * stretch)
                magnitude = math.hypot(*direction)
                normal = tuple(value / magnitude for value in direction) if magnitude else (0, 1, 0)
                key = tuple(round(value, 6) for value in position + normal)
                if key not in mapped:
                    mapped[key] = len(positions)
                    positions.append(position)
                    normals.append(normal)
                indices.append(mapped[key])
    if indices:
        kit.add_mesh(name, material, positions, normals, indices)


def appearance(name, color, roughness=.52, metalness=.16):
    return {'name': name, 'doubleSided': True, 'pbrMetallicRoughness': {
        'baseColorFactor': [*color, 1], 'roughnessFactor': roughness, 'metallicFactor': metalness,
    }}


def extract(style, source, target):
    pivot, depth, upper, lower = fronts[style]
    document, binary = read_glb(source)
    kit = Kit(document['asset']['copyright'] + '. Model modified by CLOUD ROADS.')
    frame = [(2, pivot - depth, True)]
    for primitive in document['meshes'][0]['primitives']:
        material = document['materials'][primitive['material']]
        name = material['name']
        livery = name == 'Livery_' + style.title()
        if not livery and name not in front_materials and name != 'Roof_Unit':
            continue
        a = primitive['attributes']
        vertices = [pos + normal for pos, normal in zip(accessor(document, binary, a['POSITION']), accessor(document, binary, a['NORMAL']))]
        indices = [i[0] for i in accessor(document, binary, primitive['indices'])]
        triangles = list(zip(indices[::3], indices[1::3], indices[2::3]))
        pbr = material.get('pbrMetallicRoughness', {})
        finish = appearance(name, pbr.get('baseColorFactor', [.18, .22, .24])[:3],
                            pbr.get('roughnessFactor', .65), pbr.get('metallicFactor', .15))
        if livery:
            band_low, band_high = (1.83, 1.91) if style == 'vintage' else (1.72, 1.82)
            band = [.82, .56, .20] if style == 'vintage' else [.89, .26, .027]
            for label, color, clip_y in [('upper', upper, [(1, band_high, True)]),
                                         ('lower', lower, [(1, band_low, False)]),
                                         ('stripe', band, [(1, band_low, True), (1, band_high, False)])]:
                extract_mesh(kit, 'front-' + label, appearance(label, color), vertices, triangles, frame + clip_y, pivot)
        elif name == 'Glass':
            finish['pbrMetallicRoughness']['baseColorFactor'] = [.13, .24, .29, .25]
            finish.update(alphaMode='BLEND', doubleSided=True)
            extract_mesh(kit, 'front-glass', finish, vertices, triangles, frame, pivot)
        elif name == 'Lamp_Glow':
            finish['emissiveFactor'] = [.9, .81, .63]
            extract_mesh(kit, 'front-lamps', finish, vertices, triangles, frame, pivot)
        elif name == 'Roof_Unit':
            extract_mesh(kit, 'roof-detail', finish, vertices, triangles, [], 0)
        else:
            extract_mesh(kit, 'front-' + name.lower(), finish, vertices, triangles, frame, pivot)
            if name == 'Roof':
                extract_mesh(kit, 'roof-shell', finish, vertices, triangles, [(2, -.4, True), (2, .4, False)], 0, .8)
    kit.write(target)


if __name__ == '__main__':
    extract(*sys.argv[1:])
