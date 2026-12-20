/**
 * Packs the Blender export for the web: drops attributes the runtime doesn't
 * read, quantizes and meshopt-compresses (three's GLTFLoader decodes it with
 * the meshopt decoder that ships with three).
 *
 *   node tools/ginkgo/pack.mjs tools/ginkgo/out/ginkgo.glb public/tree/ginkgo.glb
 */
import { NodeIO } from '@gltf-transform/core'
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions'
import { dedup, meshopt, prune, quantize } from '@gltf-transform/functions'
import { MeshoptEncoder } from 'meshoptimizer'

const [input, output] = process.argv.slice(2)
if (!input || !output) {
  console.error('usage: node tools/ginkgo/pack.mjs <in.glb> <out.glb>')
  process.exit(1)
}

// Normals the runtime rebuilds itself: anchors are only read for their
// corners, and the ground is flat.
const DROP = { LeafAnchors: ['NORMAL'], GroundAO: ['NORMAL'] }

await MeshoptEncoder.ready
const io = new NodeIO()
  .registerExtensions([EXTMeshoptCompression, KHRMeshQuantization])
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder })
const doc = await io.read(input)

for (const mesh of doc.getRoot().listMeshes()) {
  for (const name of DROP[mesh.getName()] ?? []) {
    for (const prim of mesh.listPrimitives()) prim.setAttribute(name, null)
  }
}

await doc.transform(
  dedup(),
  // Positions to 14 bits is under a millimetre across the tree.
  quantize({ quantizePosition: 14, quantizeColor: 10, quantizeTexcoord: 12 }),
  meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
  prune(),
)
await io.write(output, doc)
console.log(`[ginkgo] packed ${output}`)
