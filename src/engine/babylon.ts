// babylon — điểm DUY NHẤT nạp Babylon.js (npm @babylonjs/core 9, import theo đường dẫn con).
// Code Map V2 cũ viết theo kiểu CDN `const B = window.BABYLON;`. Thay vì sửa hàng nghìn chỗ
// `B.Xxx`, file này gom đúng những lớp đang dùng vào object `B` cùng tên.
// Cần lớp mới → thêm import + thêm vào `B` ở đây (không import cả gói "@babylonjs/core").

import { Engine } from "@babylonjs/core/Engines/engine";
// Separate test-only export: Node geometry measurements need no canvas/GPU.
// Production imports only B, so Vite can omit NullEngine from the game bundle.
export { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Scene } from "@babylonjs/core/scene";
import { Vector2, Vector3, Matrix, Quaternion } from "@babylonjs/core/Maths/math.vector";
import { Viewport } from "@babylonjs/core/Maths/math.viewport";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { QuadraticErrorSimplification } from "@babylonjs/core/Meshes/meshSimplification";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateCapsule } from "@babylonjs/core/Meshes/Builders/capsuleBuilder";
import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { NoiseProceduralTexture } from "@babylonjs/core/Materials/Textures/Procedurals/noiseProceduralTexture";
import { ColorCurves } from "@babylonjs/core/Materials/colorCurves";
import { ImageProcessingConfiguration } from "@babylonjs/core/Materials/imageProcessingConfiguration";
import { ParticleSystem } from "@babylonjs/core/Particles/particleSystem";
import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import { DefaultRenderingPipeline } from "@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline";
import { PointerEventTypes } from "@babylonjs/core/Events/pointerEvents";
import { Ray } from "@babylonjs/core/Culling/ray";
import { SceneLoader } from "@babylonjs/core/Loading/sceneLoader";
// T-061: Audio Engine V2 (WebAudio). Chỉ nạp engine WebAudio + hàm tạo âm/bus, không cả gói AudioV2.
import { CreateAudioEngineAsync } from "@babylonjs/core/AudioV2/webAudio/webAudioEngine";
import { CreateSoundAsync, CreateStreamingSoundAsync, CreateAudioBusAsync } from "@babylonjs/core/AudioV2/abstractAudio/audioEngineV2";

// Đăng ký thành phần chạy ngầm (side effect): picking, hạt, hậu kỳ, nạp .glb, render target.
import "@babylonjs/core/Particles/particleSystemComponent";
import "@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipelineManagerSceneComponent";
import "@babylonjs/core/Rendering/depthRendererSceneComponent";
import "@babylonjs/core/Animations/animatable";
import "@babylonjs/core/Meshes/thinInstanceMesh";
import "@babylonjs/core/Meshes/instancedMesh";
import "@babylonjs/core/Meshes/meshSimplificationSceneComponent";
import "@babylonjs/loaders/glTF/2.0/glTFLoader.js";
// T-053: GLB nén pháp tuyến/màu (tools/optimize-assets.mjs).
import "@babylonjs/loaders/glTF/2.0/Extensions/KHR_mesh_quantization.js";
// Mọi model của ValeMaker dùng ShaderMaterial riêng (màu đỉnh/skin), không dùng
// vật liệu glTF. Bỏ dựng PBR tạm rồi vứt đi, cùng các chunk PBR/BRDF tải theo nó.
SceneLoader.OnPluginActivatedObservable.add(plugin => {
  if (plugin.name === 'gltf') (plugin as unknown as { skipMaterials: boolean }).skipMaterials = true;
});
// Đoạn GLSL dùng trong ShaderMaterial tự viết (propSkin của nhân vật): bản npm không tự nạp.
import "@babylonjs/core/Shaders/ShadersInclude/bonesDeclaration";
import "@babylonjs/core/Shaders/ShadersInclude/bonesVertex";

const MeshBuilder = { CreateSphere, CreateDisc, CreatePlane, CreateCapsule };

export const B = {
  Engine, Scene,
  Vector2, Vector3, Matrix, Quaternion, Viewport, Color3, Color4,
  Mesh, VertexData, TransformNode, VertexBuffer, MeshBuilder, QuadraticErrorSimplification,
  Effect, ShaderMaterial, StandardMaterial, PBRMaterial,
  Texture, RawTexture, NoiseProceduralTexture,
  ColorCurves, ImageProcessingConfiguration,
  ParticleSystem, ArcRotateCamera, DefaultRenderingPipeline,
  PointerEventTypes, Ray, SceneLoader,
  CreateAudioEngineAsync, CreateSoundAsync, CreateStreamingSoundAsync, CreateAudioBusAsync,
};
