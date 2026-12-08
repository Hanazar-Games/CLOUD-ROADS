"""Extract reusable CC0 station fixtures; see assets/metro/README.md."""
import itertools
import math
import runpy
import sys
from pathlib import Path

helpers = runpy.run_path(str(Path(__file__).with_name('prepare-model.py')))
read_glb, accessor, islands, Kit = (helpers[key] for key in ('read_glb', 'accessor', 'islands', 'Kit'))


def extract(source, output):
    document, binary = read_glb(source)
    copyright_line = document['asset']['copyright']
    if 'CC0' not in copyright_line:
        raise ValueError('Expected the credited CC0 Innerscene station')
    kit = Kit(copyright_line)
    options = {
        'Bench timber': ('bench-seat', lambda b: b[0][0] > -26 and b[0][1] < -24 and b[2][1] < 0,
                         lambda x, y, z: (x + 25, y - 1.11, z + 6.5), [.43, .26, .12, 1], .65, .05),
        'Stainless steel': ('bench-frame', lambda b: b[0][0] > -26 and b[0][1] < -24 and b[2][1] < 0,
                            lambda x, y, z: (x + 25, y - 1.11, z + 6.5), [.43, .51, .54, 1], .31, .78),
        'Platform floor, granite tiles': ('platform-floor', lambda b: b[2][1] < 0,
                                          lambda x, y, z: (x / 60, y - 1.1, (z + 5.5) / 4), [.39, .44, .46, 1], .78, .06),
        'Platform edge coping': ('platform-edge', lambda b: b[2][1] < 0,
                                 lambda x, y, z: (x / 60, y - 1.1, z + 3.5), [.71, .72, .67, 1], .61, .08),
        'Tactile edge strip, yellow': ('platform-tactile', lambda b: b[2][1] < 0,
                                      lambda x, y, z: (x / 60, y - 1.1, z + 3.5), [.77, .56, .13, 1], .73, .03),
        'Wall cladding, enamel panels': ('wall-panel', lambda b: b[2][1] < 0,
                                        lambda x, y, z: (x / 60, (y + .9) / 7.4, z + 7.5), [.61, .72, .72, 1], .33, .19),
    }
    for mesh in document['meshes']:
        option = options.get(mesh['name'].split(' - ')[-1])
        if not option:
            continue
        name, matches, transform, color, roughness, metallic = option
        primitive = mesh['primitives'][0]
        positions = accessor(document, binary, primitive['attributes']['POSITION'])
        normals = accessor(document, binary, primitive['attributes']['NORMAL'])
        indices = [value[0] for value in accessor(document, binary, primitive['indices'])]
        selected = list(itertools.chain.from_iterable(group for bounds, group in islands(positions, indices) if matches(bounds)))
        mapping = {index: number for number, index in enumerate(sorted(set(selected)))}
        if not mapping:
            raise ValueError('No geometry found for ' + name)
        origin = transform(0, 0, 0)
        scale = [transform(*axis)[number] - origin[number] for number, axis in enumerate(((1, 0, 0), (0, 1, 0), (0, 0, 1)))]
        transformed_normals = []
        for index in mapping:
            normal = [value / factor for value, factor in zip(normals[index], scale)]
            magnitude = math.hypot(*normal)
            transformed_normals.append([value / magnitude for value in normal])
        kit.add_mesh(name, {'name': name, 'pbrMetallicRoughness': {
            'baseColorFactor': color, 'roughnessFactor': roughness, 'metallicFactor': metallic}},
            [transform(*positions[index]) for index in mapping], transformed_normals, [mapping[index] for index in selected])
    if len(kit.asset['meshes']) != len(options):
        raise ValueError('Incomplete station kit')
    kit.write(output)


if __name__ == '__main__':
    extract(*sys.argv[1:])
