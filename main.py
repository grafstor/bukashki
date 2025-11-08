
import time
import datetime
import math
import random
import numpy as np
import glm

import moderngl_window as mglw
from moderngl_window.scene.camera import KeyboardCamera, OrbitCamera

import moderngl


from numba import njit, prange
from numba import int32, float64, boolean, typed
from numba.experimental import jitclass
from numba.typed import Dict, List
from numba.core import types

SCREEN_WIDTH, SCREEN_HEIGHT = 1280, 720
CELL_RADIUS = 6
DISPLAY_CELL_RADIUS_MULT = 0.007
FRICTION = 0.97
FPS = 40
PARTICLE_COUNT = 100

CELL_ID_ITERATOR = 1

SPEED_MULTIPLIER = 10

DT = 1/FPS

BOND_FORCE_MULTIPLIER = 5.0 

CELL_TYPES = {
    "X": {"mass": 1, "energy_storage": 1, "energy": -1, "color": (255, 0, 0)},
    "Leaf": {"mass": 0.8, "energy_storage": 0.5, "energy": +1, "color": (103, 212, 36)},
    "Eye": {"mass": 1, "energy_storage": 0, "energy": 0, "color": (250, 255, 255)},
    "Fang": {"mass": 1, "energy_storage": 0.4, "energy": +3, "color": (240, 238, 213)},
    "Scale": {"mass": 0.3, "energy_storage": 0, "energy": 0, "color": (182, 203, 204)},
    "Paw": {"mass": 1, "energy_storage": 0, "energy": -2, "color": (25, 25, 255)},
}

for ct in CELL_TYPES:
    CELL_TYPES[ct]['color'] = tuple((float(c)/255 for c in CELL_TYPES[ct]['color']))


CELL_TYPES_LIST = list(CELL_TYPES.keys())
print(CELL_TYPES)

spec = [
    ('id', int32),
    ('type_id', int32),
    ('mass', float64),
    ('energy_storage', float64),
    ('energy', float64),
    ('x', float64),
    ('y', float64),
    ('vx', float64),
    ('vy', float64),
    ('ax', float64),
    ('ay', float64),
    ('bond', int32[:]),  
    ('rules', int32[:]) 
]

@jitclass(spec)
class Cell:
    def __init__(self, id, cell_type_id, mass, energy_storage, energy, x, y, rules):
        self.id = id

        self.type_id = cell_type_id

        self.mass = mass
        self.energy_storage = energy_storage
        self.energy = energy
        
        self.x = x
        self.y = y

        self.vx = random.uniform(-1.01, 1.01)
        self.vy = random.uniform(-1.01, 1.01)

        self.ax = 0
        self.ay = 0

        self.bond =  np.zeros(15, dtype=np.int32)
        self.rules = rules

    def distance_to(self, other):
        return math.sqrt((self.x - other.x)**2 + (self.y - other.y)**2)

    def bond_with(self, other):
        if self.can_bond_with(other):
            for i in range(len(self.bond)):
                if self.bond[i] == 0:
                    self.bond[i] = other.id
                    break

            for i in range(len(other.bond)):
                if other.bond[i] == 0:
                    other.bond[i] = self.id
                    break
            other.rules[self.type_id] -= 1
            self.rules[other.type_id] -= 1

    def can_bond_with(self, other):
        return other.rules[self.type_id] > 0 and self.rules[other.type_id] > 0

class Genome:
    def __init__(self, genome_sequence, max_connections):
        self.genome_sequence = genome_sequence  
        self.max_connections = max_connections 

class Bukashka:
    def __init__(self, genome, start_x, start_y):
        self.genome = genome
        self.cells = []

        self.create_cells(start_x, start_y)
        x_cell_conn = self.connect_cells()
        self.remove_cells(x_cell_conn)

    def remove_cells(self, x_cell_conn):
        new_cells = []
        for cell in self.cells:
            if np.any(cell.bond != 0) and cell.id in x_cell_conn:
                new_cells.append(cell)
        self.cells = new_cells

    def get_rules(self, cell_type_id, max_connections):
        rules = []

        types_len = len(CELL_TYPES)

        for i in range(types_len):
            for j in range(types_len - i - 1):
                max_connections[i + j + 1][i] = max_connections[i][i + j + 1]

        rules = np.array(max_connections[cell_type_id], dtype=np.int32)

        return rules

    def create_cells(self, start_x, start_y):
        global CELL_ID_ITERATOR

        cell_types = list(CELL_TYPES.keys())
        x, y = start_x, start_y

        for i, count in enumerate(self.genome.genome_sequence):
            for _ in range(count):
                cell_type = cell_types[i]
                print(count, cell_type)
                cell_type_id = list(CELL_TYPES.keys()).index(cell_type)

                mass = CELL_TYPES[cell_type]["mass"]
                energy_storage = CELL_TYPES[cell_type]["energy_storage"]
                energy = CELL_TYPES[cell_type]["energy"]
                rules = self.get_rules(cell_type_id, self.genome.max_connections)
                CELL_ID_ITERATOR += 1

                new_cell = Cell(CELL_ID_ITERATOR,
                    cell_type_id,
                    mass,
                    energy_storage,
                    energy,
                    x,
                    y,
                    rules)
                self.cells.append(new_cell)

                x += random.random()*3-1.5
                y += random.random()*3-1.5

    def connect_cells(self):
        x_cell_connect = set()
        is_bonded = True
        while is_bonded:
            is_bonded = False
            for i, cell in enumerate(self.cells):

                for j, other_cell in enumerate(self.cells):
                    if j == i: continue
                    # other_cell = random.choice(self.cells)

                    if cell.can_bond_with(other_cell):
                        if cell.type_id == 0 or other_cell.type_id == 0 or \
                             cell.id in x_cell_connect or other_cell.id in x_cell_connect:
                            x_cell_connect.add(cell.id)
                            x_cell_connect.add(other_cell.id)

                        cell.bond_with(other_cell)
                        is_bonded = True
                    # break
        return x_cell_connect

    def draw(self):
        for cell in self.cells:
            print(f"Cell {cell.type_id} at ({cell.x}, {cell.y}) - Bond: {[c for c in cell.bond]}")

def generate_random_genome():
    types_len = len(CELL_TYPES)

    tnm = [1, 6, 2, 2, 6, 3]

    genome_sequence = [random.randint(0, tnm[i]) for i in range(types_len)]
    genome_sequence[0] = 1 
    max_connections = [[0 for _ in range(types_len)] for _ in range(types_len)]

    for i in range(types_len):
        max_conn = 3
        for j in range(types_len - i - 1):
            conn = random.randint(0, 3)
            if random.randint(0, 1) and max_conn - conn > 0:
                max_connections[i][i + j + 1] = conn
                max_conn -= conn

    print(genome_sequence)
    [print(*e) for e in max_connections]

    return Genome(genome_sequence, max_connections)


@njit(fastmath=True)
def apply_friction(cell):
    cell.vx *= FRICTION
    cell.vy *= FRICTION

@njit(fastmath=True)
def normalize_velocity(cell):
    magnitude = (cell.vx * cell.vx + cell.vy * cell.vy)**0.5
    if magnitude > 0.5:
        cell.vx /= magnitude
        cell.vy /= magnitude

@njit(fastmath=True)
def update_position(cell, dt):
    cell.x += cell.vx * dt
    cell.y += cell.vy * dt

@njit(fastmath=True)
def compute_cell_hash(cell, cell_size):
    return (int(cell.x // cell_size), int(cell.y // cell_size))

@njit(fastmath=True)
def compute_interaction_optimized(cells, cell_size, speed_multiplier):
    # Создаем пустой словарь с ключами-координатами (tuple) и списками индексов
    cell_map = dict()
    # Распределяем клетки по ячейкам
    for i in range(len(cells)):
        cell_hash = compute_cell_hash(cells[i], cell_size)
        if cell_hash not in cell_map:
            cell_map[cell_hash] = List.empty_list(types.int64)  # Создаем пустой список
        cell_map[cell_hash].append(i)

    # Рассчитываем взаимодействия
    for cell_hash, indices in cell_map.items():
        # Взаимодействие внутри одной ячейки
        
        for i in range(len(indices)):
            for j in range(i + 1, len(indices)):
                compute_interaction(cells[indices[i]], cells[indices[j]], speed_multiplier)

        # Взаимодействие с соседними ячейками
        for dx in [-1, 0, 1]:
            for dy in [-1, 0, 1]:
                if dy == 0 and dx == 0:
                    continue

                neighbor_hash = (cell_hash[0] + dx, cell_hash[1] + dy)
                if neighbor_hash in cell_map:
                    neighbor_indices = cell_map[neighbor_hash]
                    for i in prange(len(indices)):
                        for j in range(len(neighbor_indices)):
                            compute_interaction(cells[indices[i]], cells[neighbor_indices[j]], speed_multiplier)

@njit(fastmath=True)
def compute_interaction(a, b, speed_multiplier):
    dx = a.x - b.x
    dy = a.y - b.y
    dist2 = dx * dx + dy * dy
    dist = max((dist2)**0.5, 1e-8)  # Avoid division by zero
    overlap = max(0, 2 * CELL_RADIUS - dist)

    if overlap > 0 or b.id in a.bond:
        angle = math.atan2(dy, dx)
        
        if b.id in a.bond:
            force_magnitude = BOND_FORCE_MULTIPLIER * (dist - CELL_RADIUS) / CELL_RADIUS
        else:
            force_magnitude = overlap / CELL_RADIUS

        force_magnitude *= speed_multiplier
        da = force_magnitude / a.mass
        db = force_magnitude / b.mass

        if b.id in a.bond:
            a.vx -= math.cos(angle) * da
            a.vy -= math.sin(angle) * da
            b.vx += math.cos(angle) * db
            b.vy += math.sin(angle) * db
        else:
            a.vx += math.cos(angle) * da
            a.vy += math.sin(angle) * da
            b.vx -= math.cos(angle) * db
            b.vy -= math.sin(angle) * db


@njit(fastmath=True, parallel=True)
def update_cells(cells, dt, speed_multiplier):
    cell_size = 5 * CELL_RADIUS

    # for i in range(len(cells)):
    for i in prange(len(cells)):  # Параллельный цикл
        cell = cells[i]

        apply_friction(cell)
        update_position(cell, dt)
        normalize_velocity(cell)

        # for j in range(i + 1, len(cells)):
            # compute_interaction(cell, cells[j], speed_multiplier)

    compute_interaction_optimized(cells, cell_size, speed_multiplier)



organisms = []
for i in range(30):
    for j in range(30):
        genome = generate_random_genome()
        organism = Bukashka(genome, start_x=i*100, start_y=j*100)
        organisms.append(organism)

cells = []

for organism in organisms:
    cells.extend(organism.cells)

class CameraWindow(mglw.WindowConfig):
    def __init__(self, **kwargs):
        super().__init__(**kwargs)
        self.camera = KeyboardCamera(self.wnd.keys, fov=90, aspect_ratio=self.wnd.aspect_ratio)
        self.camera_enabled = True
        # self.camera.velocity = self.camera.velocity
        x, y, z = self.camera.position
        self.camera.set_position(x, y, z+0.1)

    def on_key_event(self, key, action, modifiers):
        keys = self.wnd.keys

        if self.camera_enabled:
            if key == self.camera.keymap.BACKWARD:
                if action == self.camera.keys.ACTION_PRESS:
                    self.camera.move_down(True)
                if action == self.camera.keys.ACTION_RELEASE:
                    self.camera.move_down(False)

            elif key == self.camera.keymap.FORWARD:
                if action == self.camera.keys.ACTION_PRESS:
                    self.camera.move_up(True)
                if action == self.camera.keys.ACTION_RELEASE:
                    self.camera.move_up(False)
            else:
                self.camera.key_input(key, action, modifiers)
            

        if action == keys.ACTION_PRESS:
            if key == keys.SPACE:
                self.timer.toggle_pause()

    # def on_mouse_position_event(self, x: int, y: int, dx, dy):
    #     if self.camera_enabled:
    #         self.camera.rot_state(-dx, -dy)

    def on_resize(self, width: int, height: int):
        self.camera.projection.update(aspect_ratio=self.wnd.aspect_ratio)

    def on_mouse_scroll_event(self, x_offset: float, y_offset: float) -> None:
        x, y, z = self.camera.position
        # print(z)
        if y_offset < 0:
            self.camera.set_position(x, y, z*(1.3))
        else:
            self.camera.set_position(x, y, z*(1/1.3))


vertex_shader = """
#version 330

uniform mat4 m_proj;
uniform mat4 m_model;
uniform mat4 m_cam;

in vec2 in_position;
in vec3 in_color;

out vec3 frag_color;

uniform float radius;

void main() {
    vec2 scaled = (in_position / 1000) * 2.0 - 1.0;
    gl_PointSize = radius * 7.0;
    gl_Position = m_proj * m_cam * m_model * vec4(scaled, 0.0, 1.0);
    frag_color = in_color;
}
"""

fragment_shader = """
#version 330

in vec3 frag_color;
out vec4 fragColor;

void main() {
    vec2 temp = gl_PointCoord - vec2(0.5);
    float f = dot(temp, temp);
    float ln = length(gl_PointCoord);

    float glow = 0.01 / f;
    if (ln < 0.2){
        discard; 
    }

    fragColor = vec4(frag_color, 1.); 
}
"""
    # fragColor = vec4(frag_color, glow*glow); 

class GeometryBbox(CameraWindow):
    size = (SCREEN_WIDTH, SCREEN_HEIGHT)
    fullscreen = False
    title='Букашки'
    resizable=False
    vsync=True
    gl_version=(3, 3)

    def __init__(self, **kwargs):
        super().__init__(**kwargs)
        self.wnd.mouse_exclusivity = True
        self.prog = self.ctx.program(vertex_shader=vertex_shader, fragment_shader=fragment_shader)
        self.ctx.enable(moderngl.BLEND)
        self.ctx.enable(moderngl.PROGRAM_POINT_SIZE)


        initial_capacity = len(cells)
        vbo_reserve = initial_capacity * 2 * 4
        color_vbo_reserve = initial_capacity * 3 * 4

        self.vbo = self.ctx.buffer(reserve=vbo_reserve)
        self.color_vbo = self.ctx.buffer(reserve=color_vbo_reserve)

        self.vao = self.ctx.vertex_array(self.prog, [
            (self.vbo, '2f', 'in_position'),  # Атрибут для позиций (x, y)
            (self.color_vbo, '3f', 'in_color')  # Атрибут для цветов (r, g, b)
        ])

        self.prog['radius'] = 4
        self.prog["m_model"].write(glm.translate(glm.vec3(0.0, 0.0, -1.0)))

    def on_render(self, time: float, frame_time: float):
        self.ctx.clear()
        frame_time = min(0.02, frame_time)
        update_cells(cells, frame_time, SPEED_MULTIPLIER)

        positions = []
        colors = []

        for cell in cells:
            positions.append((cell.x, cell.y))
            cell_type = CELL_TYPES_LIST[cell.type_id]
            colors.append(CELL_TYPES[cell_type]['color'])

        positions = np.array(positions, dtype='f4')*10
        colors = np.array(colors, dtype='f4') 

        self.vbo.write(positions.tobytes())
        self.color_vbo.write(colors.tobytes())


        self.prog["m_proj"].write(self.camera.projection.matrix)
        self.prog["m_cam"].write(self.camera.matrix)

        self.vao.render(moderngl.POINTS)


if __name__ == "__main__":
    mglw.run_window_config(GeometryBbox)

    # for exp_i in range(5):

    #     n = 1000
    #     st = time.time()

    #     frame_time = 0.016
    #     for i in range(n):
    #         update_cells(cells, frame_time, SPEED_MULTIPLIER)

    #     tt = time.time() - st

    #     print(f'Experiment {exp_i}: {n/tt} it per second, {len(cells)} cells')















