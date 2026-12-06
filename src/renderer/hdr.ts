const outputRange = matchMedia('(dynamic-range: high)')
const gpuFormat: GPUTextureFormat = 'rgba16float'
const shader = `
@vertex fn vertex(@builtin(vertex_index) index: u32) -> @builtin(position) vec4f {
  let vertices = array<vec2f, 3>(vec2f(-1, -1), vec2f(3, -1), vec2f(-1, 3));
  return vec4f(vertices[index], 0, 1);
}
@group(0) @binding(0) var source: texture_2d<f32>;
@fragment fn fragment(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let rgb = textureLoad(source, vec2u(position.xy), 0).rgb;
  let luminance = dot(rgb, vec3f(0.2126, 0.7152, 0.0722));
  let gain = 1.0 + 0.35 * smoothstep(0.68, 1.0, luminance);
  return vec4f(rgb * gain, 1.0);
}
`

export const hdrDisplay = outputRange
type Engine = { device: GPUDevice; pipeline: GPURenderPipeline }
let engine: Promise<Engine | null> | undefined

async function createEngine(): Promise<Engine | null> {
  try {
    const adapter = await navigator.gpu?.requestAdapter()
    if (!adapter || adapter.info.isFallbackAdapter) return null
    const device = await adapter.requestDevice()
    const module = device.createShaderModule({ code: shader })
    const pipeline = await device.createRenderPipelineAsync({
      layout: 'auto',
      vertex: { module, entryPoint: 'vertex' },
      fragment: { module, entryPoint: 'fragment', targets: [{ format: gpuFormat }] },
    })
    void device.lost.then(() => { engine = undefined })
    return { device, pipeline }
  } catch {
    return null
  }
}

export async function hdrCanvas(source: HTMLCanvasElement, output = outputRange.matches) {
  if (!output) return null
  const active = await (engine ??= createEngine())
  if (!active) return null
  const { device, pipeline } = active
  const canvas = document.createElement('canvas')
  canvas.width = source.width
  canvas.height = source.height
  canvas.style.cssText = source.style.cssText
  const context = canvas.getContext('webgpu')
  if (!context) return null
  let texture: GPUTexture | undefined
  device.pushErrorScope('validation')
  try {
    context.configure({
      device,
      format: gpuFormat,
      colorSpace: 'srgb',
      toneMapping: { mode: 'extended' },
      alphaMode: 'opaque',
    })
    texture = device.createTexture({
      size: [source.width, source.height],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    })
    device.queue.copyExternalImageToTexture({ source }, { texture }, [source.width, source.height])
    const binding = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: texture.createView() }],
    })
    const encoder = device.createCommandEncoder()
    const pass = encoder.beginRenderPass({
      colorAttachments: [{
        view: context.getCurrentTexture().createView(),
        loadOp: 'clear',
        storeOp: 'store',
        clearValue: [0, 0, 0, 1],
      }],
    })
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, binding)
    pass.draw(3)
    pass.end()
    device.queue.submit([encoder.finish()])
    if (await device.popErrorScope()) {
      context.unconfigure()
      texture.destroy()
      return null
    }
    void device.queue.onSubmittedWorkDone().finally(() => texture?.destroy()).catch(() => {})
    return canvas
  } catch {
    await device.popErrorScope().catch(() => {})
    texture?.destroy()
    context.unconfigure()
    return null
  }
}
