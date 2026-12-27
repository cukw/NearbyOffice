import { ROOM_LIMITS } from '../../../server/static/room'
import { Program, Texture, type OGLRenderingContext } from 'ogl'
import { DEPTH, SCREEN } from './office'
import { DISPLAY, EMISSIVE, FLOOR, HEAD, MATERIAL_STRIDE, SHELL, Surface, TABLE } from './primitives'

// One repeatable, mipmapped tile for wood grain, plaster and fabric. R8 costs
// 16 KiB before mipmaps and requires no network or image decoding.
function noise(gl: OGLRenderingContext) {
  const data = new Uint8Array(128 * 128)
  let seed = 123
  for (let i = 0; i < data.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    data[i] = seed >>> 24
  }
  return new Texture(gl, {
    image: data, width: 128, height: 128,
    format: WebGL2RenderingContext.RED, internalFormat: WebGL2RenderingContext.R8,
    minFilter: gl.LINEAR_MIPMAP_LINEAR, wrapS: gl.REPEAT, wrapT: gl.REPEAT, flipY: false,
  })
}

const vertex = `#version 300 es
in vec3 position, normal;
in vec4 rowX, rowY, rowZ, tint;
uniform vec4 seats[${ROOM_LIMITS.seats}];
uniform vec4 heads[${ROOM_LIMITS.seats}];
uniform vec2 stretch;
uniform mat4 projectionMatrix, modelViewMatrix;
out vec3 point, unit, surfaceNormal;
flat out vec3 base;
flat out int groupId, material;
flat out float voice;

void main() {
  unit = position;
  base = tint.rgb;
  groupId = int(floor(tint.w / ${MATERIAL_STRIDE}.0));
  material = int(tint.w) - groupId * ${MATERIAL_STRIDE};
  vec4 p = vec4(position, 1.);
  point = vec3(dot(rowX,p), dot(rowY,p), dot(rowZ,p));
  mat3 basis = transpose(mat3(rowX.xyz, rowY.xyz, rowZ.xyz));
  vec3 n = transpose(inverse(basis)) * normal;
  voice = 0.;
  if (groupId >= 0) {
    if (groupId >= ${HEAD}) {
      groupId -= ${HEAD};
      vec4 turn = heads[groupId];
      mat2 pitch = mat2(turn.z,-turn.w,turn.w,turn.z);
      mat2 yaw = mat2(turn.x,turn.y,-turn.y,turn.x);
      vec3 pivot = vec3(0.,1.45,.035);
      point -= pivot;
      point.yz = pitch * point.yz;
      point.xz = yaw * point.xz;
      point += pivot;
      n.yz = pitch * n.yz;
      n.xz = yaw * n.xz;
    }
    vec4 seat = seats[groupId];
    point.xz = point.xz * seat.z + seat.xy;
    n.xz *= seat.z;
    voice = seat.w;
  } else {
    float scale = groupId == ${TABLE} ? stretch.x :
      (groupId == ${SHELL} || groupId == ${FLOOR} || groupId == ${EMISSIVE} ? stretch.y : 1.);
    point.x *= scale;
    n.x /= scale;
  }
  surfaceNormal = normalize(n);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(point, 1.);
}`

const fragment = `#version 300 es
precision highp float;
precision highp int;
in vec3 point, unit, surfaceNormal;
flat in vec3 base;
flat in int groupId, material;
flat in float voice;
uniform vec2 dimensions;
uniform sampler2D slide, grain;
uniform mat4 modelViewMatrix, projectionMatrix;
uniform vec3 cameraPosition;
out vec4 result;

const vec2 screenCenter = vec2(${SCREEN.x}, ${SCREEN.y});
const vec2 screenSize = vec2(${SCREEN.width}, ${SCREEN.width * 9 / 16});
const float roomDepth = ${DEPTH};
const vec3 sunDir = normalize(vec3(-1., .815, -.38));

float randomTile(vec2 p) { return texture(grain, p).r - .5; }

// Trace one direction back to the four window panes. The penumbra widens
// across the floor, tabletop and people with distance from the glass.
float windowLight(float x) {
  vec2 pane = point.zy + vec2(.15, 0.) + x * sunDir.zy / -sunDir.x;
  float blur = .012 + x * .017;
  float bars = abs(fract(pane.x / 1.13 + .5) - .5) * 1.13;
  float aperture = min(2.26 - abs(pane.x), 1.07 - abs(pane.y - 2.13));
  return smoothstep(-blur, blur, aperture) *
    smoothstep(.033 - blur, .033 + blur, min(bars, abs(pane.y - 2.72)));
}

vec3 skyline() {
  vec2 q = point.zy;
  vec3 color = base;
  if (material == ${Surface.Glass}) {
    color = mix(vec3(1.,.914,.754), vec3(.369,.679,.923), smoothstep(1.52,3.25,q.y));
  } else {
    vec2 cell = fract(q * vec2(14.,12.));
    float windows = smoothstep(.26,.36,cell.x) * smoothstep(.35,.5,cell.y);
    color *= .92 + windows * .15;
    color = mix(vec3(.266,.433,.558),color,smoothstep(.75,1.76,q.y));
  }
  float haze = 1. - smoothstep(.05,.73,abs(q.y - 1.94));
  float glass = 1. - smoothstep(.04,.39,abs(q.x - .62 * q.y + .65));
  return mix(color,vec3(1.,.96,.9),.31 * haze + .18 * glass);
}

float oak(vec2 uv) {
  float warp = randomTile(uv * vec2(.005,.024));
  uv.y += warp * .036 + .008 * sin(uv.x * 3. + uv.y * 5.);
  float streak = randomTile(uv * vec2(.013,.24));
  float fiber = randomTile(uv * vec2(.077,.92));
  float ring = sin(uv.y * 132. + 1.6 * streak);
  float fade = 1. - smoothstep(.005,.025,fwidth(uv.y));
  return 1. + .065 * warp + .15 * streak + .12 * fiber + .027 * fade * ring;
}

float outsideRect(vec2 p, vec2 halfSize) {
  vec2 d = abs(p) - halfSize;
  return length(max(d,0.)) + min(max(d.x,d.y),0.);
}

void main() {
  if (groupId == ${DISPLAY}) {
    vec2 pixel = vec2(point.z > 0. ? -point.x : point.x, point.y);
    // An application window can change shape mid-stream. Fit it without a canvas copy.
    vec2 size = vec2(textureSize(slide, 0));
    float aspect = (size.x * screenSize.y) / (size.y * screenSize.x);
    vec2 uv = (pixel - screenCenter) / screenSize * max(vec2(1.), vec2(1. / aspect, aspect)) + .5;
    vec3 color = texture(slide, uv).rgb;
    result = vec4(any(greaterThan(abs(uv - .5), vec2(.5))) ? vec3(.063,.102,.157) : color, 1.);
    return;
  }
  if (groupId == ${EMISSIVE}) {
    result = vec4(skyline(),1.);
    return;
  }
  vec3 n = normalize(surfaceNormal);
  bool inside = projectionMatrix[3][3] == 0.;
  vec3 eye = inside ? normalize(cameraPosition - point) :
    vec3(modelViewMatrix[0].z, modelViewMatrix[1].z, modelViewMatrix[2].z);
  float x = point.x + .5 * dimensions.y;
  float z = point.z + .5 * roomDepth;
  float sky = .5 + .5 * n.y;
  float window = windowLight(x);
  float nearWindow = 1. - smoothstep(0.,6.8,x);
  float facing = dot(n,sunDir);
  float diffuse = max(facing,0.);
  float rim = 1. - clamp(dot(eye,n),0.,1.);
  float highlight = max(0.,dot(normalize(eye + sunDir),n));
  float ao = 1.;
  vec3 paint = base;
  vec3 shine = vec3(0.);

  if (material == ${Surface.Oak}) {
    vec2 uv = vec2(point.x + point.z * abs(n.x), point.z + point.y);
    if (groupId == ${SHELL} && point.y > 1. && min(x,dimensions.y - x) < .3) uv = point.zy;
    if (groupId == ${SHELL} && ((x > dimensions.y - 1.46 && z < .13) || (x < 1.46 && z > roomDepth - .13))) {
      uv = point.yx;
      ao *= 1. - .67 * abs(n.x);
    }
    if (groupId == ${FLOOR}) uv.x += 1.23 * floor(z / (roomDepth / 20.));
    paint *= oak(uv);
    shine += vec3(1.,.88,.72) * (.04 + .07 * window) * pow(highlight,18.);
    shine += vec3(.10,.16,.23) * rim * rim * nearWindow * sky;
  } else if (material == ${Surface.Plaster}) {
    float corner = inside ? max(min(x,dimensions.y - x),min(z, roomDepth - z)) : max(x,z);
    vec2 wall = vec2(point.z > 0. ? -point.x : point.x, point.y);
    float under = outsideRect(wall - screenCenter - vec2(.055,-.09), .5 * screenSize + .084);
    ao *= .62 + .38 * smoothstep(.0,1.24,corner);
    ao *= .62 + .38 * smoothstep(.0,.61,point.y);
    if (z < .01 || z > roomDepth - .01) {
      ao *= .45 + .55 * smoothstep(-.04,.35,under);
      ao *= .64 + .36 * smoothstep(.0,.27,outsideRect(wall + vec2(.5 * dimensions.y - 1.15,-1.31),vec2(.65,1.32)));
      ao *= .68 + .32 * smoothstep(.0,.26,outsideRect(wall-vec2(.31,.43),vec2(1.76,.34)));
      float bounce = 1. - smoothstep(.0,.86,abs(point.y - .79));
      shine += vec3(.08,.039,.012) * bounce * (1. - smoothstep(1.45,2.24,abs(wall.x - .25)));
    } else {
      float sill = outsideRect(point.zy - vec2(-.15,2.02), vec2(2.33,1.07));
      ao *= .44 + .56 * smoothstep(.0,.32,sill);
      shine += vec3(.045,.078,.124) * (1. - smoothstep(.0,.65,sill));
    }
    paint *= 1. + .054 * randomTile(vec2(point.x+point.z, point.y) * 1.3);
  } else if (material == ${Surface.Metal} || material == ${Surface.Glass}) {
    float fresnel = rim * rim;
    shine += vec3(.84,.92,1.) * (.09 * fresnel + .22 * pow(highlight,38.));
    shine += vec3(.048,.062,.084) * smoothstep(.15,.9,reflect(-eye,n).y);
    if (material == ${Surface.Glass}) {
      vec2 panel = unit.xy + .5;
      float line = smoothstep(.47,.7,fract(panel.y * 7.));
      float width = .54 + .21 * sin(floor(panel.y * 7.) * 4.);
      if (panel.x > .26 && panel.x < width && panel.y < .85) shine += vec3(.07,.15,.19) * line;
      if (panel.x < .17) shine += vec3(.012,.043,.052);
    }
  } else if (material == ${Surface.Skin}) {
    diffuse = max(.0,(facing + .32) / 1.32);
    shine += vec3(1.,.61,.42) * (.047 * pow(highlight,15.) + .064 * rim * rim);
    ao *= 1. - .32 * smoothstep(1.55,1.72,point.y) * (1. - max(n.y,0.));
  } else if (material == ${Surface.Hair}) {
    shine += vec3(1.,.84,.71) * (.073 * pow(highlight,14.) + .068 * rim * rim);
  } else if (material == ${Surface.Cloth} || material == ${Surface.Jacket}) {
    if (material == ${Surface.Jacket} && unit.z > .06) {
      float lapel = abs(unit.x) - 1.12 * (point.y - .99);
      float edge = max(.005, fwidth(lapel) * .5);
      paint *= .79 + .21 * smoothstep(.064 - edge,.064 + edge,lapel);
      paint = mix(vec3(.99,.97,.92),paint,smoothstep(-edge,edge,lapel));
    }
    paint *= 1. + .08 * randomTile((unit.xy + unit.z) * .61);
    shine += vec3(.06,.079,.092) * rim * rim;
  } else if (material == ${Surface.Leaf}) {
    diffuse = max(diffuse, -.42 * facing);
    paint *= .78 + .43 * (unit.y + .5) + .24 * exp(-96. * abs(unit.x));
    shine += vec3(.86,1.,.61) * (.135 * pow(highlight,21.) + .026 * rim);
  }

  if (groupId == ${FLOOR}) {
    float table = outsideRect(point.xz - vec2(.19,.22),vec2(.5 * dimensions.x,.84));
    float cover = 1. - smoothstep(-.23,.52,table);
    window *= 1. - cover;
    ao *= (1. - .56 * cover) * (.42 + .58 * smoothstep(.0,.68,min(x,z)));
    ao *= .71 + .29 * smoothstep(0.,.28,min(dimensions.y - x,roomDepth - z));
  } else if (groupId == ${SHELL} && point.y < 2.6) {
    // Recesses between the shelves.
    vec2 shelf = point.z < 0. ? vec2(x,z) : vec2(dimensions.y - x,roomDepth - z);
    if (shelf.x > .53 && shelf.x < 1.73 && shelf.y > .1 && shelf.y < .56) {
      float row = fract((point.y - .14) / .493);
      ao *= .52 + .48 * smoothstep(.14,.55,shelf.y);
      ao *= .58 + .42 * smoothstep(.0,.22,min(row,1. - row));
    }
  } else if (groupId >= 0) {
    ao *= .61 + .39 * smoothstep(.04,.97,point.y);
    if (material == ${Surface.Jacket}) ao *= 1. - .43 * smoothstep(1.07,1.23,point.y);
  }

  // Approximate linear-light shading, warm floor bounce and cool skylight.
  vec3 ambient = mix(vec3(.38,.258,.194),vec3(.616,.744,.914),sky);
  ambient *= .84 + .25 * max(n.z,0.) + .1 * sky;
  ambient += vec3(.21,.29,.39) * nearWindow * (.48 - .46 * n.x);
  vec3 sunlight = vec3(1.,.83,.61) * diffuse * (.67 + window * 1.39);
  vec3 linear = (paint * paint * (ambient + sunlight) + shine) * ao;
  // Roll off the brightest sunlit surfaces while retaining their hue.
  vec3 rgb = sqrt(max(linear,0.));
  vec3 excess = max(rgb - .84,0.);
  rgb = min(rgb,.84) + excess / (1. + 5. * excess);
  rgb += vec3(.015,.21,.147) * voice;
  result = vec4(rgb,1.);
}`

// These soft footprints cost one instanced draw, independent of attendance.
// No shadow maps, depth copies or extra framebuffers.
const contact = `#version 300 es
precision highp float;
in vec3 point, unit;
flat in vec3 base;
uniform vec2 dimensions;
out vec4 result;
void main() {
  vec2 q = 2. * abs(unit.xz);
  float d = mix(length(q),max(q.x,q.y),base.g);
  float strength = 1. - smoothstep(.07,1.,d);
  if (point.y > .86 && point.y < .88) {
    vec2 edge = vec2(.5 * dimensions.x,.7) - abs(point.xz - vec2(0.,.15));
    strength *= smoothstep(.0,.055,min(edge.x,edge.y));
  }
  result = vec4(.063,.044,.052,base.r * strength);
}`

export function lighting(gl: OGLRenderingContext, seats: number[], heads: number[], stretch: number[], dimensions: number[], slide: {value: Texture}) {
  const common = { dimensions: { value: dimensions }, stretch: { value: stretch }, seats: { value: seats }, heads: { value: heads } }
  const solid = new Program(gl, {
    vertex, fragment, uniforms: { ...common, slide, grain: { value: noise(gl) } },
  })
  const footprints = new Program(gl, {
    vertex, fragment: contact, transparent: true, depthWrite: false, uniforms: common,
  })
  footprints.setBlendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  return { solid, footprints }
}
