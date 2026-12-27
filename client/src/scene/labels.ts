import { ROOM_LIMITS } from '../../../server/static/room'
import { Geometry, Mesh, Program, Texture, type OGLRenderingContext } from 'ogl'
import type { Participant } from '../types'

// One canvas atlas and one instanced draw for every name. Billboard sizes are
// expressed in CSS pixels so zoom and Retina resolution don't stretch the type.
export function nameplates(gl: OGLRenderingContext, seats: number[]) {
  const atlas = document.createElement('canvas')
  atlas.width = 256
  const texture = new Texture(gl, { image: atlas, generateMipmaps: false, minFilter: gl.LINEAR })
  const pixels = [1, 1]
  const entries = new Float32Array(ROOM_LIMITS.seats * 3)
  const geometry = new Geometry(gl, {
    position: { size: 2, data: new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]) },
    label: { size: 3, data: entries, instanced: 1 },
  })
  const program = new Program(gl, {
    transparent: true, depthWrite: false, depthTest: false,
    vertex: `#version 300 es
      in vec2 position;
      in vec3 label;
      uniform mat4 projectionMatrix, modelViewMatrix;
      uniform vec4 seats[${ROOM_LIMITS.seats}];
      uniform vec2 pixels;
      out vec2 uv;
      out float speaking;
      void main(){
        vec4 seat = seats[int(label.x)];
        vec4 anchor = projectionMatrix * modelViewMatrix * vec4(seat.x, 1.97, seat.y, 1.);
        anchor.xy += (position - vec2(.5, 0.)) * vec2(label.y, 56.) * pixels * (1. + seat.w * .08) * anchor.w;
        gl_Position = anchor;
        uv = vec2(position.x * label.y / 256., 1. - (label.x + 1. - position.y) * label.z);
        speaking = seat.w;
      }`,
    fragment: `#version 300 es
      precision mediump float;
      in vec2 uv;
      in float speaking;
      uniform sampler2D atlas;
      out vec4 result;
      void main() {
        vec4 color = texture(atlas, uv);
        result = vec4(mix(color.rgb, vec3(.16,.95,.69), min(speaking*1.8,.48)), color.a);
      }`,
    uniforms: { seats: { value: seats }, pixels: { value: pixels }, atlas: { value: texture } },
  })
  const mesh = new Mesh(gl, { geometry, program, frustumCulled: false })

  function write(people: Participant[], selfId: string, inside = false) {
    atlas.height = 56 * Math.max(1, people.length)
    const c = atlas.getContext('2d')!
    c.font = '600 25px system-ui, sans-serif'
    c.textBaseline = 'middle'
    c.textAlign = 'center'
    let count = 0
    for (const { seat, name, userId } of people) {
      if (!name) continue
      const self = userId === selfId
      if (self && inside) continue
      let label = name
      if (c.measureText(label).width > 213) {
        const letters = Array.from(label)
        while (letters.length && c.measureText(letters.join('') + '…').width > 213) letters.pop()
        label = letters.join('') + '…'
      }
      const width = Math.ceil(c.measureText(label).width + 39)
      const top = seat * 56
      c.fillStyle = self ? '#86eed1' : '#142231f7'
      c.beginPath()
      c.roundRect(2, top + 2, width - 4, 47, 16)
      c.fill()
      c.beginPath()
      c.moveTo(width / 2 - 7, top + 48)
      c.lineTo(width / 2, top + 55)
      c.lineTo(width / 2 + 7, top + 48)
      c.fill()
      c.fillStyle = self ? '#122d2b' : '#ffffff'
      c.fillText(label, width / 2, top + 25)
      entries.set([seat, width, 1 / people.length], count++ * 3)
    }
    texture.needsUpdate = true
    geometry.setInstancedCount(count)
    geometry.attributes.label!.needsUpdate = true
    mesh.visible = count > 0
  }
  return { mesh, write, pixels }
}
