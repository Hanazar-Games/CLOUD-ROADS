"""Extract reusable parts from Innerscene's CC0 metro GLB. See assets/metro/README.md."""
import itertools
import json
import math
import struct
import sys
from collections import defaultdict
from pathlib import Path


def read_glb(path):
    contents = Path(path).read_bytes()
    magic, version, _, size, kind = struct.unpack_from('<4sIIII', contents)
    if (magic, version, kind) != (b'glTF', 2, 0x4e4f534a):
        raise ValueError('Expected a glTF 2.0 binary')
    return json.loads(contents[20:20 + size]), memoryview(contents)[28 + size:]


def accessor(document, binary, index):
    item = document['accessors'][index]
    view = document['bufferViews'][item['bufferView']]
    offset = view.get('byteOffset', 0) + item.get('byteOffset', 0)
    element = '<' + {5123: 'H', 5125: 'I', 5126: 'f'}[item['componentType']] * {'SCALAR': 1, 'VEC3': 3}[item['type']]
    item_size = struct.calcsize(element)
    stride = view.get('byteStride', item_size)
    if stride != item_size:
        return [struct.unpack_from(element, binary, offset + i * stride) for i in range(item['count'])]
    end = offset + item['count'] * item_size
    return list(struct.iter_unpack(element, binary[offset:end]))


def islands(vertices, indices):
    triangles = list(zip(indices[::3], indices[1::3], indices[2::3]))
    keys = [tuple(round(value, 4) for value in point) for point in vertices]
    nearby = defaultdict(list)
    for index, triangle in enumerate(triangles):
        for vertex in triangle:
            nearby[keys[vertex]].append(index)
    remaining = set(range(len(triangles)))
    while remaining:
        queue, group = [remaining.pop()], []
        while queue:
            triangle = triangles[queue.pop()]
            group.extend(triangle)
            for vertex in triangle:
                for adjacent in nearby[keys[vertex]]:
                    if adjacent in remaining:
                        remaining.remove(adjacent)
                        queue.append(adjacent)
        bounds = [(min(vertices[i][axis] for i in group), max(vertices[i][axis] for i in group)) for axis in range(3)]
        yield bounds, group


def in_span(bounds, first, last, tolerance=.002):
    return first - tolerance <= bounds[0][0] and bounds[0][1] <= last + tolerance


def centered(x, y, z, center=9.5, length=1):
    return -z, y, (x - center) / length


PALETTE = {
    'Body, silver-white': ('Painted aluminium', [.63, .71, .72, 1], .24, .37),
    'Displays, dark (blank)': ('Destination glass', [.012, .035, .048, 1], .20, .35),
    'Doors, dark grey': ('Door enamel', [.37, .48, .49, 1], .22, .4),
    'Floor, grey': ('Cabin floor', [.21, .26, .28, 1], .06, .83),
    'Glazing': ('Tinted glass', [.19, .33, .41, .22], .14, .22),
    'Grab poles, yellow': ('Grab rails', [.79, .54, .18, 1], .21, .35),
    'Headlamps': ('Headlamp lens', [.75, .91, 1, 1], .05, .25),
    'Roof equipment, grey': ('Roof equipment', [.22, .29, .31, 1], .28, .58),
    'Rubber, bellows, seals': ('Gangway bellows', [.08, .11, .13, 1], .02, .89),
    'Seats, blue': ('Teal upholstery', [.055, .28, .30, 1], .02, .72),
    'Underframe and bogies': ('Bogie steel', [.11, .14, .16, 1], .3, .56),
    'Wheels, steel': ('Wheel steel', [.23, .27, .29, 1], .48, .52),
}


class Kit:
    def __init__(self, copyright_line):
        self.binary = bytearray()
        self.asset = {'asset': {'version': '2.0', 'copyright': copyright_line,
                                'generator': 'CLOUD ROADS metro kit'},
                      'scene': 0, 'scenes': [{'nodes': []}], 'nodes': [],
                      'materials': [], 'meshes': [], 'accessors': [], 'bufferViews': []}

    def add(self, name, material_name, vertices, normals, indices):
        title, color, metallic, roughness = PALETTE[material_name]
        material = {'name': title, 'pbrMetallicRoughness': {'baseColorFactor': color, 'metallicFactor': metallic, 'roughnessFactor': roughness}}
        if material_name == 'Glazing':
            material.update(alphaMode='BLEND', doubleSided=True)
        if material_name == 'Headlamps':
            material['emissiveFactor'] = [.6, .8, 1]
        if material_name == 'Seats, blue':
            material['emissiveFactor'] = [.012, .037, .041]
        self.add_mesh(name, material, vertices, normals, indices)

    def add_mesh(self, name, material, vertices, normals, indices):
        materials = self.asset['materials']
        if material not in materials:
            materials.append(material)
        views = {}
        for semantic, values, line, component, kind in (
            ('POSITION', vertices, 'fff', 5126, 'VEC3'), ('NORMAL', normals, 'fff', 5126, 'VEC3'),
            ('indices', [(i,) for i in indices], 'H', 5123, 'SCALAR'),
        ):
            offset = len(self.binary)
            for value in values:
                self.binary.extend(struct.pack('<' + line, *value))
            size = len(self.binary) - offset
            self.binary.extend(b'\x00' * (-size % 4))
            view_list, accessor_list = self.asset['bufferViews'], self.asset['accessors']
            view_list.append({'buffer': 0, 'byteOffset': offset, 'byteLength': size})
            record = {'bufferView': len(view_list) - 1, 'componentType': component, 'count': len(values), 'type': kind}
            if semantic == 'POSITION':
                record.update(min=[min(axis) for axis in zip(*values)], max=[max(axis) for axis in zip(*values)])
            views[semantic] = len(accessor_list)
            accessor_list.append(record)
        meshes, nodes = self.asset['meshes'], self.asset['nodes']
        nodes.append({'name': name, 'mesh': len(meshes)})
        self.asset['scenes'][0]['nodes'].append(len(nodes) - 1)
        index = views.pop('indices')
        meshes.append({'primitives': [{'attributes': views, 'indices': index, 'material': materials.index(material)}]})

    def write(self, path):
        self.asset['buffers'] = [{'byteLength': len(self.binary)}]
        manifest = json.dumps(self.asset, separators=(',', ':')).encode()
        manifest += b' ' * (-len(manifest) % 4)
        header = struct.pack('<4sIIII', b'glTF', 2, 28 + len(manifest) + len(self.binary), len(manifest), 0x4e4f534a)
        Path(path).write_bytes(header + manifest + struct.pack('<II', len(self.binary), 0x004e4942) + self.binary)


def extract(source, output):
    document, binary = read_glb(source)
    kit = Kit(document['asset']['copyright'])
    for mesh in document['meshes']:
        material = mesh['name'].split(' - ')[-1]
        options = {
            'Body, silver-white': [
                ('nose', lambda b: b[0][1] < .002, lambda x, y, z: centered(x, y, z, -.3)),
                ('roof', lambda b: in_span(b, 0, 19) and b[1][0] > 3.34 and b[0][1] > 18.99,
                 lambda x, y, z: centered(x, y, z, 9.5, 19)),
            ],
            'Displays, dark (blank)': [('destination', lambda b: b[0][0] < 0, lambda x, y, z: centered(x, y, z, -.3))],
            'Headlamps': [('headlamps', lambda b: b[0][0] < 0, lambda x, y, z: centered(x, y, z, -.3))],
            'Doors, dark grey': [('door-frame', lambda b: in_span(b, 1.755, 2.395) and b[2][0] > 0,
                                  lambda x, y, z: (-z + 1.44, y, (x - 2.075) / .64))],
            'Glazing': [
                ('windscreen', lambda b: b[0][0] < 0, lambda x, y, z: centered(x, y, z, -.3)),
                ('window', lambda b: in_span(b, 3.171, 6.23) and b[2][0] > 0,
                 lambda x, y, z: (-z, y, (x - 4.7005) / 3.059)),
                ('door-window', lambda b: in_span(b, 1.755, 2.395) and b[2][0] > 0,
                 lambda x, y, z: (-z + 1.44, y, (x - 2.075) / .64)),
            ],
            'Underframe and bogies': [
                ('sill', lambda b: in_span(b, 0, 19) and b[0][1] > 18.99 and b[0][0] < .01,
                 lambda x, y, z: centered(x, y, z, 9.5, 19)),
                ('bogie', lambda b: in_span(b, 1.3, 4.1), lambda x, y, z: centered(x, y, z, 2.7)),
            ],
            'Wheels, steel': [('wheelset', lambda b: in_span(b, 1.18, 2.02), lambda x, y, z: centered(x, y - .42, z, 1.6))],
            'Floor, grey': [('floor', lambda b: in_span(b, 0, 19), lambda x, y, z: centered(x, y, z, 9.5, 18.88))],
            'Roof equipment, grey': [('roof-equipment', lambda b: in_span(b, 4, 6.5), lambda x, y, z: centered(x, y, z, 5.25))],
            'Seats, blue': [('seat-bay', lambda b: in_span(b, 3.2, 6.2), lambda x, y, z: centered(x, y, z, 4.7, 3))],
            'Grab poles, yellow': [('grab-pole', lambda b: in_span(b, 1.482, 1.518), lambda x, y, z: centered(x, y, z, 1.5))],
            'Rubber, bellows, seals': [('gangway', lambda b: in_span(b, 19, 19.6), lambda x, y, z: centered(x, y, z, 19.3))],
        }.get(material)
        if not options:
            continue
        primitive = mesh['primitives'][0]
        positions = accessor(document, binary, primitive['attributes']['POSITION'])
        normals = accessor(document, binary, primitive['attributes']['NORMAL'])
        all_indices = [value[0] for value in accessor(document, binary, primitive['indices'])]
        groups = list(islands(positions, all_indices))
        for name, matches, transform in options:
            source_indices = list(itertools.chain.from_iterable(indices for bounds, indices in groups if matches(bounds)))
            indices = {index: i for i, index in enumerate(sorted(set(source_indices)))}
            if not indices:
                raise ValueError('No geometry found for ' + name)
            longitudinal_scale = transform(1, 0, 0)[2] - transform(0, 0, 0)[2]
            transformed_normals = []
            for i in indices:
                x, y, z = normals[i]
                direction = (-z, y, x / longitudinal_scale)
                magnitude = math.hypot(*direction)
                transformed_normals.append(tuple(value / magnitude for value in direction))
            kit.add(name, material, [transform(*positions[i]) for i in indices], transformed_normals,
                    [indices[i] for i in source_indices])
    kit.write(output)


if __name__ == '__main__':
    extract(*sys.argv[1:])
