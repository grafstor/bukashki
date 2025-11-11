
import time
import math
import random
import numpy as np

import glm
import moderngl
import moderngl_window as mglw
from moderngl_window.scene.camera import KeyboardCamera

from numba import njit, prange
from numba import int32, float64
from numba.experimental import jitclass
from numba.typed import List
from numba.core import types

import imgui
from moderngl_window.integrations.imgui import ModernglWindowRenderer

SCREEN_WIDTH, SCREEN_HEIGHT = 1280, 720
CELL_RADIUS = 6
FRICTION = 0.97
FPS = 40
SPEED_MULTIPLIER = 10.0
BOND_FORCE_MULTIPLIER = 5.0

CELL_ID_ITERATOR = 1

CELL_TYPES = {
    "X": {"mass": 1, "energy_storage": 1, "energy": -1, "color": (255, 0, 0)},
    "Leaf": {"mass": 0.8, "energy_storage": 0.5, "energy": +1, "color": (103, 212, 36)},
    "Eye": {"mass": 1, "energy_storage": 0, "energy": 0, "color": (250, 255, 255)},
    "Fang": {"mass": 1, "energy_storage": 0.4, "energy": +3, "color": (240, 238, 213)},
    "Scale": {"mass": 0.3, "energy_storage": 0, "energy": 0, "color": (182, 203, 204)},
    "Paw": {"mass": 1, "energy_storage": 0, "energy": -2, "color": (25, 25, 255)},
}
for ct in CELL_TYPES:
    CELL_TYPES[ct]['color'] = tuple((float(c) / 255 for c in CELL_TYPES[ct]['color']))
CELL_TYPES_LIST = list(CELL_TYPES.keys())

# ----------------- Numba cell jitclass -----------------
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
    ('rules', int32[:]),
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
        self.ax = 0.0
        self.ay = 0.0
        self.bond = np.zeros(15, dtype=np.int32)
        self.rules = rules

    def distance_to(self, other):
        return math.sqrt((self.x - other.x) ** 2 + (self.y - other.y) ** 2)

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
                cell_type_id = list(CELL_TYPES.keys()).index(cell_type)
                mass = CELL_TYPES[cell_type]["mass"]
                energy_storage = CELL_TYPES[cell_type]["energy_storage"]
                energy = CELL_TYPES[cell_type]["energy"]
                rules = self.get_rules(cell_type_id, self.genome.max_connections)
                CELL_ID_ITERATOR += 1
                new_cell = Cell(
                    CELL_ID_ITERATOR,
                    cell_type_id,
                    mass,
                    energy_storage,
                    energy,
                    x,
                    y,
                    rules,
                )
                self.cells.append(new_cell)
                x += random.random() * 3 - 1.5
                y += random.random() * 3 - 1.5

    def connect_cells(self):
        x_cell_connect = set()
        is_bonded = True
        while is_bonded:
            is_bonded = False
            for i, cell in enumerate(self.cells):
                for j, other_cell in enumerate(self.cells):
                    if j == i:
                        continue
                    if cell.can_bond_with(other_cell):
                        if (
                            cell.type_id == 0
                            or other_cell.type_id == 0
                            or cell.id in x_cell_connect
                            or other_cell.id in x_cell_connect
                        ):
                            x_cell_connect.add(cell.id)
                            x_cell_connect.add(other_cell.id)
                        cell.bond_with(other_cell)
                        is_bonded = True
        return x_cell_connect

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
    return Genome(genome_sequence, max_connections)

# ----------------- Numba simulation kernels -----------------
@njit(fastmath=True)
def apply_friction(cell):
    cell.vx *= FRICTION
    cell.vy *= FRICTION

@njit(fastmath=True)
def normalize_velocity(cell):
    magnitude = (cell.vx * cell.vx + cell.vy * cell.vy) ** 0.5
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
    cell_map = dict()
    for i in range(len(cells)):
        cell_hash = compute_cell_hash(cells[i], cell_size)
        if cell_hash not in cell_map:
            cell_map[cell_hash] = List.empty_list(types.int64)
        cell_map[cell_hash].append(i)

    for cell_hash, indices in cell_map.items():
        for i in range(len(indices)):
            for j in range(i + 1, len(indices)):
                compute_interaction(cells[indices[i]], cells[indices[j]], speed_multiplier)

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
    dist = max((dist2) ** 0.5, 1e-11)
    overlap = max(0.0, 2 * CELL_RADIUS - dist)

    if overlap > 0.0 or b.id in a.bond:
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
    for i in prange(len(cells)):
        cell = cells[i]
        apply_friction(cell)
        update_position(cell, dt)
        normalize_velocity(cell)
    compute_interaction_optimized(cells, cell_size, speed_multiplier)

# ----------------- World build helpers -----------------
organisms = []
cells = []

def build_world(grid_w=30, grid_h=30, spacing=100, seed=None):
    global organisms, cells, CELL_ID_ITERATOR
    if seed is not None:
        random.seed(seed)
        np.random.seed(seed)
    CELL_ID_ITERATOR = 1
    organisms = []
    for i in range(grid_w):
        for j in range(grid_h):
            genome = generate_random_genome()
            organism = Bukashka(genome, start_x=i * spacing, start_y=j * spacing)
            organisms.append(organism)
    cells = []
    for organism in organisms:
        cells.extend(organism.cells)
    return organisms, cells

def compute_bounds(cells):
    if len(cells) == 0:
        return (0.0, 0.0), (1.0, 1.0)
    xs = np.array([c.x for c in cells], dtype=np.float32)
    ys = np.array([c.y for c in cells], dtype=np.float32)
    minx, maxx = float(xs.min()), float(xs.max())
    miny, maxy = float(ys.min()), float(ys.max())
    cx = 0.5 * (minx + maxx)
    cy = 0.5 * (miny + maxy)
    hx = max(1.0, 0.5 * (maxx - minx))
    hy = max(1.0, 0.5 * (maxy - miny))
    return (cx, cy), (hx, hy)


# Initial world
build_world()

# ----------------- Shaders (2D view with zoom/center) -----------------
vertex_shader = """
#version 330
uniform vec2 u_center;       // world center of view
uniform vec2 u_world_half;   // reference half size of world bbox
uniform float u_zoom;        // zoom factor (1.0 = fit world bbox to screen)
uniform float u_point_size;

in vec2 in_position;
in vec3 in_color;
out vec3 frag_color;

void main() {
    // Map world coords to NDC using center and zoom
    vec2 ndc = (in_position - u_center) / (u_world_half / u_zoom);
    gl_PointSize = u_point_size;
    gl_Position = vec4(ndc, 0.0, 1.0);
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

    float glow = 0.1 / f;
    if (ln < 0.2){
        discard; 
    }

    
    fragColor = vec4(frag_color, glow*glow); 

}
"""


class CameraWindow(mglw.WindowConfig):
    def __init__(self, **kwargs):
        super().__init__(**kwargs)
        # KeyboardCamera is kept only for key mapping convenience (SPACE etc). We don't use its matrices now.
        self.camera = KeyboardCamera(self.wnd.keys, fov=90, aspect_ratio=self.wnd.aspect_ratio)

    def on_key_event(self, key, action, modifiers):
        keys = self.wnd.keys
        if action == keys.ACTION_PRESS:
            if hasattr(self, "view_zoom"):
                if key == keys.COMMA:          # <
                    self.view_zoom *= 1.3      # zoom out (или поменяй знак по вкусу)
                    self._apply_view_uniforms()
                elif key == keys.PERIOD:       # >
                    self.view_zoom /= 1.3      # zoom in
                    self._apply_view_uniforms()
            if key == keys.SPACE and hasattr(self, "sim_paused"):
                self.sim_paused = not self.sim_paused

    def on_resize(self, width: int, height: int):
        # nothing special for 2D
        pass

class GeometryBbox(CameraWindow):
    size = (SCREEN_WIDTH, SCREEN_HEIGHT)
    fullscreen = False
    title = "Bukashki"
    resizable = False
    vsync = True
    gl_version = (3, 3)

    def __init__(self, **kwargs):
        super().__init__(**kwargs)

        # GL program
        self.prog = self.ctx.program(vertex_shader=vertex_shader, fragment_shader=fragment_shader)
        self.ctx.enable(moderngl.BLEND)
        # Use standard alpha blending
        self.ctx.blend_func = moderngl.SRC_ALPHA, moderngl.ONE_MINUS_SRC_ALPHA
        self.ctx.enable(moderngl.PROGRAM_POINT_SIZE)

        # Buffers/VAO
        initial_capacity = max(1, len(cells))
        vbo_reserve = initial_capacity * 2 * 4
        color_vbo_reserve = initial_capacity * 3 * 4

        self.vbo = self.ctx.buffer(reserve=vbo_reserve)
        self.color_vbo = self.ctx.buffer(reserve=color_vbo_reserve)
        self.vao = self.ctx.vertex_array(
            self.prog,
            [
                (self.vbo, "2f", "in_position"),
                (self.color_vbo, "3f", "in_color"),
            ],
        )

        # View parameters (2D)
        self.world_center, self.world_half = compute_bounds(cells)
        self.view_center = list(self.world_center)  # mutable [cx, cy]
        self.view_zoom = 1.0
        self.point_radius = 8.0  # bigger by default to be visible

        self._apply_view_uniforms()

        # UI setup
        imgui.create_context()
        self.imgui = ModernglWindowRenderer(self.wnd)

        # UI scaling
        self.ui_scale = 1.8
        self._apply_ui_scale(init=True)

        # Panels / state
        self.show_left_panel = True
        self.show_right_panel = True
        self.left_panel_width = 340
        self.right_panel_width = 340
        self.floating_alpha = 0.8

        self.sim_paused = False
        self.sim_speed = 1.0
        self.steps_per_frame = 1
        self.sim_time = 0.0
        self.step_count = 0
        self.speed_multiplier = float(SPEED_MULTIPLIER)
        self.last_fps = 0.0

        # world params
        self.grid_w = 30
        self.grid_h = 30
        self.spacing = 100
        self.seed = None

        self.render_enabled = True
        self.turbo_mode = True              # крутить симуляцию в «турбо» при выключенном рендере
        self.turbo_fixed_dt = 0.002         # шаг интеграции в турбо (2 мс). Можно править в UI
        self.turbo_wall_time = 0.03         # бюджет времени на симуляцию за кадр (30 мс). Можно править в UI
        self.auto_disable_vsync = True      # автоматически вырубать VSync в турбо

    def _apply_view_uniforms(self):
        # Make sure half size isn't zero
        hx, hy = max(1e-3, self.world_half[0]), max(1e-3, self.world_half[1])
        self.prog["u_center"] = (float(self.view_center[0]), float(self.view_center[1]))
        self.prog["u_world_half"] = (float(hx), float(hy))
        self.prog["u_zoom"] = float(self.view_zoom)
        self.prog["u_point_size"] = float(self.point_radius)

    def _apply_ui_scale(self, init=False):
        io = imgui.get_io()
        io.font_global_scale = self.ui_scale

    def on_resize(self, width: int, height: int):
        super().on_resize(width, height)
        self.imgui.resize(width, height)

    def _format_time(self, t):
        s = int(t)
        h = s // 3600
        m = (s % 3600) // 60
        ss = s % 60
        return f"{h:02d}:{m:02d}:{ss:02d}"

    def _rebuild_world(self):
        global organisms, cells
        organisms, cells = build_world(self.grid_w, self.grid_h, self.spacing, self.seed)
        # Orphan buffers to new capacity
        initial_capacity = max(1, len(cells))
        vbo_reserve = initial_capacity * 2 * 4
        color_vbo_reserve = initial_capacity * 3 * 4
        self.vbo.orphan(vbo_reserve)
        self.color_vbo.orphan(color_vbo_reserve)
        # Reset stats
        self.step_count = 0
        self.sim_time = 0.0
        # Recompute world bounds and fit view
        self.world_center, self.world_half = compute_bounds(cells)
        self.view_center = list(self.world_center)
        self.view_zoom = 1.0
        self._apply_view_uniforms()

    def _fit_view(self):
        self.world_center, self.world_half = compute_bounds(cells)
        self.view_center = list(self.world_center)
        self.view_zoom = 1.0
        self._apply_view_uniforms()

    def _reset_view(self):
        self.view_center = list(self.world_center)
        self.view_zoom = 1.0
        self._apply_view_uniforms()

    def _draw_left_panel(self):
        if not self.show_left_panel:
            return
        imgui.set_next_window_position(0, 0, imgui.ONCE)
        imgui.set_next_window_size(self.left_panel_width, self.wnd.size[1], imgui.ONCE)
        flags = imgui.WINDOW_NO_MOVE | imgui.WINDOW_NO_RESIZE
        opened, _ = imgui.begin("Settings", True, flags)
        if opened:
            imgui.text("Simulation")
            _, self.sim_paused = imgui.checkbox("Pause", self.sim_paused)
            if imgui.button("Step once"):
                if self.sim_paused:
                    dt = min(0.05, 1.0 / max(1.0, FPS)) * self.sim_speed
                    update_cells(cells, dt, self.speed_multiplier)
                    self.sim_time += dt
                    self.step_count += 1
            imgui.same_line()
            if imgui.button("Regenerate world"):
                self._rebuild_world()

            _, self.sim_speed = imgui.slider_float("Time speed", self.sim_speed, 0.0, 5.0, "%.2f x")
            _, self.steps_per_frame = imgui.slider_int("Steps per frame", self.steps_per_frame, 1, 10)
            _, self.point_radius = imgui.slider_float("Point size", self.point_radius, 2.0, 20.0, "%.1f")
            self._apply_view_uniforms()

            _, self.speed_multiplier = imgui.slider_float("Force multiplier", self.speed_multiplier, 0.1, 50.0, "%.1f")

            imgui.separator()
            imgui.text("View")
            if imgui.button("Fit view to world"):
                self._fit_view()
            imgui.same_line()
            if imgui.button("Reset view"):
                self._reset_view()
            _, self.view_zoom = imgui.slider_float("Zoom", self.view_zoom, 0.2, 10.0, "%.2f")
            self._apply_view_uniforms()

            imgui.separator()
            imgui.text("Rendering")
            _, self.render_enabled = imgui.checkbox("Enable scene rendering", self.render_enabled)

            imgui.separator()
            imgui.text("Turbo (no render)")
            _, self.turbo_mode = imgui.checkbox("Turbo when rendering is disabled", self.turbo_mode)
            changed, wall_ms = imgui.slider_float("Turbo wall time (ms)", self.turbo_wall_time * 1000.0, 0.0, 200.0, "%.0f")
            if changed:
                self.turbo_wall_time = max(0.0, wall_ms / 1000.0)
            changed, fixed_ms = imgui.slider_float("Turbo fixed dt (ms)", self.turbo_fixed_dt * 1000.0, 0.2, 5.0, "%.1f")
            if changed:
                self.turbo_fixed_dt = fixed_ms / 1000.0
            _, self.auto_disable_vsync = imgui.checkbox("Auto disable VSync in turbo", self.auto_disable_vsync)

            imgui.separator()
            imgui.text("World generator")
            _, self.grid_w = imgui.slider_int("Grid width", self.grid_w, 1, 50)
            _, self.grid_h = imgui.slider_int("Grid height", self.grid_h, 1, 50)
            _, self.spacing = imgui.slider_int("Grid spacing", self.spacing, 20, 300)

            imgui.separator()
            if imgui.button("Screenshot"):
                ts = time.strftime("%Y%m%d_%H%M%S")
                self.wnd.screenshot(f"screenshot_{ts}.png")
            imgui.same_line()
            vs = self.wnd.vsync
            changed, vs = imgui.checkbox("VSync", vs)
            if changed:
                self.wnd.vsync = vs

            imgui.separator()
            imgui.text("UI")
            changed, self.ui_scale = imgui.slider_float("UI scale", self.ui_scale, 0.7, 2.5, "%.2f")
            if changed:
                self._apply_ui_scale(init=False)

        imgui.end()

    def _draw_right_panel(self):
        if not self.show_right_panel:
            return
        w, h = self.wnd.size
        imgui.set_next_window_position(w - self.right_panel_width, 0, imgui.ONCE)
        imgui.set_next_window_size(self.right_panel_width, h, imgui.ONCE)
        flags = imgui.WINDOW_NO_MOVE | imgui.WINDOW_NO_RESIZE
        # WindowFlags.NoResize is not in all versions; using WINDOW_NO_RESIZE instead:
        flags = imgui.WINDOW_NO_MOVE | imgui.WINDOW_NO_RESIZE
        opened, _ = imgui.begin("Info", True, flags)
        if opened:
            imgui.text("Status")
            imgui.text(f"Paused: {'Yes' if self.sim_paused else 'No'}")
            imgui.text(f"Time: {self._format_time(self.sim_time)}  ({self.sim_time:.2f}s)")
            imgui.text(f"Steps: {self.step_count}")
            imgui.text(f"FPS: {self.last_fps:.1f}")
            imgui.separator()
            imgui.text("Scene")
            imgui.text(f"Organisms: {len(organisms)}")
            imgui.text(f"Cells: {len(cells)}")
            imgui.separator()
            imgui.text("View bounds")
            imgui.text(f"Center: ({self.view_center[0]:.1f}, {self.view_center[1]:.1f})")
            imgui.text(f"Half: ({self.world_half[0]:.1f}, {self.world_half[1]:.1f})")
        imgui.end()

    def _draw_floating_buttons(self):
        w, h = self.wnd.size
        imgui.push_style_var(imgui.STYLE_ALPHA, self.floating_alpha)

        flags = imgui.WINDOW_NO_DECORATION | imgui.WINDOW_ALWAYS_AUTO_RESIZE | imgui.WINDOW_NO_MOVE

        # Left launcher
        imgui.set_next_window_position(10, h / 2 - 20, imgui.ALWAYS)
        imgui.set_next_window_bg_alpha(self.floating_alpha)
        imgui.begin("left_float", False, flags)
        if imgui.button("≡"):
            self.show_left_panel = not self.show_left_panel
        imgui.end()

        # Right launcher
        imgui.set_next_window_position(w - 40, h / 2 - 20, imgui.ALWAYS)
        imgui.set_next_window_bg_alpha(self.floating_alpha)
        imgui.begin("right_float", False, flags)
        if imgui.button("i"):
            self.show_right_panel = not self.show_right_panel
        imgui.end()

        # Play/Pause button
        imgui.set_next_window_position(10, h - 70, imgui.ALWAYS)
        imgui.set_next_window_bg_alpha(self.floating_alpha)
        imgui.begin("playpause_float", False, flags)
        if imgui.button("Pause" if not self.sim_paused else "Play", width=110, height=34):
            self.sim_paused = not self.sim_paused
        imgui.end()

        imgui.pop_style_var()


    def on_render(self, time_now: float, frame_time: float):
        # Рендер-очистка делаем только если рендер включён (исключим лишние вызовы GL)
        if self.render_enabled:
            self.ctx.clear(0.0, 0.0, 0.0, 1.0)

        # Simulation
        if not self.sim_paused:
            if self.render_enabled or not self.turbo_mode:
                # Обычный режим: симуляция привязана ко времени кадра (удобно для виз. стабильности)
                frame_time = min(0.05, frame_time)
                steps = max(1, self.steps_per_frame)
                dt_total = frame_time * self.sim_speed
                dt = dt_total / steps
                for _ in range(steps):
                    update_cells(cells, dt, self.speed_multiplier)
                    self.sim_time += dt
                    self.step_count += 1
            else:
                # TURBO: рендер отключен — крутим симуляцию «как можно быстрее» в пределах wall-бюджета
                # по желанию — автоматически отключаем VSync, чтобы swap не блокировал
                if self.auto_disable_vsync and self.wnd.vsync:
                    self.wnd.vsync = False

                dt = self.turbo_fixed_dt * max(1.0, self.sim_speed)
                start = time.perf_counter()
                budget = self.turbo_wall_time
                # Если бюджет == 0, всё равно сделаем хотя бы один шаг
                if budget <= 0.0:
                    update_cells(cells, dt, self.speed_multiplier)
                    self.sim_time += dt
                    self.step_count += 1
                else:
                    # tight loop до исчерпания бюджета
                    while (time.perf_counter() - start) < budget:
                        update_cells(cells, dt, self.speed_multiplier)
                        self.sim_time += dt
                        self.step_count += 1

        # Update buffers and draw only if rendering is enabled
        if self.render_enabled:
            if len(cells) > 0:
                positions = np.array([(c.x, c.y) for c in cells], dtype="f4")
                colors = np.array([CELL_TYPES[CELL_TYPES_LIST[c.type_id]]["color"] for c in cells], dtype="f4")
            else:
                positions = np.zeros((1, 2), dtype="f4")
                colors = np.zeros((1, 3), dtype="f4")

            self.vbo.write(positions.tobytes())
            self.color_vbo.write(colors.tobytes())

            # Update uniforms
            self._apply_view_uniforms()

            # Draw points
            with self.ctx.scope(enable=moderngl.PROGRAM_POINT_SIZE | moderngl.BLEND):
                self.vao.render(moderngl.POINTS)

        # UI (рисуем всегда, чтобы можно было вернуть рендер обратно)
        imgui.new_frame()
        self._draw_floating_buttons()
        self._draw_left_panel()
        self._draw_right_panel()
        imgui.render()
        self.imgui.render(imgui.get_draw_data())

        # FPS smoothing (для информации)
        if frame_time > 1e-6:
            cur_fps = 1.0 / frame_time
            self.last_fps = (self.last_fps * 0.9 + cur_fps * 0.1) if self.last_fps > 0 else cur_fps

    def on_key_event(self, key, action, modifiers):
        self.imgui.key_event(key, action, modifiers)
        if self.imgui.io.want_capture_keyboard:
            return
        keys = self.wnd.keys
        if action == keys.ACTION_PRESS:
            if key == keys.SPACE:
                self.sim_paused = not self.sim_paused
            elif key == keys.COMMA:   # <
                self.view_zoom *= 1.3
                self._apply_view_uniforms()
            elif key == keys.PERIOD:  # >
                self.view_zoom /= 1.3
                self._apply_view_uniforms()

    def on_mouse_position_event(self, x, y, dx, dy):
        self.imgui.mouse_position_event(x, y, dx, dy)

    def on_mouse_press_event(self, x, y, button):
        self.imgui.mouse_press_event(x, y, button)

    def on_mouse_release_event(self, x, y, button):
        self.imgui.mouse_release_event(x, y, button)

    def on_mouse_scroll_event(self, x_offset, y_offset):
        self.imgui.mouse_scroll_event(x_offset, y_offset)

    def on_unicode_char_entered(self, char):
        self.imgui.unicode_char_entered(char)

if __name__ == "__main__":
    mglw.run_window_config(GeometryBbox)
