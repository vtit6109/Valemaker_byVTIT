// Placeholder landscape; replace with an authored Blender mesh when available.
import { B } from '../engine/babylon.ts';
import { GLSL_ENV, ENV_UNIFORMS } from '../core/shaderlib.js';
import { createFarmInstances } from './CropView.js';

B.Effect.ShadersStore.farRingVertexShader = `precision highp float;
attribute vec3 position;attribute vec3 normal;attribute vec3 color;
uniform mat4 worldViewProjection;
varying vec3 vPos;varying vec3 vN;varying vec3 vColor;
void main(){vPos=position;vN=normal;vColor=color;gl_Position=worldViewProjection*vec4(position,1.);}`;
B.Effect.ShadersStore.farRingFragmentShader = `precision highp float;
varying vec3 vPos;varying vec3 vN;varying vec3 vColor;
${GLSL_ENV}
void main(){vec3 n=normalize(vN);vec3 c=vColor*mix(1.,0.72,wetness);
 c=mix(c,vec3(0.86,0.91,0.96),snowCover*0.65);
 vec3 lit=c*(ambient(n)+sunColor*max(dot(n,sunDir),0.)*cloudShade(vPos.xz));
 lit=mix(vec3(dot(lit,vec3(0.3,0.59,0.11))),lit,0.88);
 gl_FragColor=vec4(applyFog(lit,vPos,1.),1.);}`;

export function createFarRing(scene, td, env, plantAssets, water) {
  // Bury the two exported ribbon ends under low hills beyond the playable edge.
  const ribbon = water.v.length / 3 - 192;
  const ends = [0, ribbon - 2].map(i => ({
    x: (water.v[i*3] + water.v[(i+1)*3]) / 2,
    z: (water.v[i*3+1] + water.v[(i+1)*3+1]) / 2,
    y: Math.max(water.v[i*3+2], water.v[(i+1)*3+2]),
  }));
  const x0=td.X0, x1=x0+td.NX-1, z0=td.Y0, z1=z0+td.NY-1;
  const edge=[];
  for(let c=0;c<td.NX-1;c++) edge.push([c,0,0,-1]);
  for(let r=0;r<td.NY-1;r++) edge.push([td.NX-1,r,1,0]);
  for(let c=td.NX-1;c>0;c--) edge.push([c,td.NY-1,0,1]);
  for(let r=td.NY-1;r>0;r--) edge.push([0,r,-1,0]);
  // The first ring matches every map vertex; the outer ring approaches a circle.
  const cx=(x0+x1)/2, cz=(z0+z1)/2;
  function point(i,d) {
    const [c,r]=edge[i], x=x0+c, z=z0+r;
    const dx=x-cx, dz=z-cz, radius=Math.hypot(dx,dz);
    const expanded=radius+(560-radius)*d/600;
    const px=cx+dx/radius*expanded, pz=cz+dz/radius*expanded;
    const base=td.H[td.idx(c,r)];
    const fade=Math.min(d/90,1), rise=Math.min(d/500,1);
    const hills=(Math.sin(px*0.018+1.2)*9+Math.cos(pz*0.022-0.7)*8+Math.sin((px+pz)*0.012)*11)*fade;
    let height=base*(1-fade)+hills+rise*rise*(95+30*Math.sin(px*0.007)*Math.cos(pz*0.009));
    for (const end of ends) {
      const near=Math.max(0,1-Math.hypot(px-end.x,pz-end.z)/35);
      height=Math.max(height,base+(end.y+5-base)*near*Math.min(d/12,1));
    }
    return [px,height,pz];
  }
  const distances=[0,4,12,24,40,56,72,88,104,120,140,160,180,200,225,250,275,300,330,360,390,420,450,480,510,540,570,600];
  // Edge colors are sampled once at initialization; painting the edge does not update this placeholder.
  const pos=[], colors=[], indices=[], n=edge.length;
  for(const d of distances) for(let i=0;i<n;i++) {
    pos.push(...point(i,d));
    // Gần mép: màu đất thật → giữa: cỏ/rừng xanh lá (có loang) → xa: núi ngả lam (phối cảnh khí quyển).
    const [c,r]=edge[i], k=td.idx(c,r)*3, g=Math.min(d/120,1), b=Math.max(0,Math.min((d-260)/300,1));
    const v=0.92+0.08*Math.sin(i*0.37+d*0.05);
    const gr=[0.30*v,0.46*v,0.22*v], far=[0.40,0.52,0.58];
    for(let q=0;q<3;q++) colors.push((td.C[k+q]/255*(1-g)+gr[q]*g)*(1-b)+far[q]*b);
  }
  for(let j=0;j<distances.length-1;j++) for(let i=0;i<n;i++) {
    const a=j*n+i,b=j*n+(i+1)%n,c=(j+1)*n+i,d=(j+1)*n+(i+1)%n;
    indices.push(a,b,c,b,d,c);
  }
  const normals=[]; B.VertexData.ComputeNormals(pos,indices,normals);
  const mesh=new B.Mesh('farRing',scene);
  mesh.setVerticesData('position',pos); mesh.setVerticesData('normal',normals); mesh.setVerticesData('color',colors); mesh.setIndices(indices);
  mesh.isPickable=false; mesh.checkCollisions=false;
  const material=new B.ShaderMaterial('farRingMat',scene,'farRing',{
    attributes:['position','normal','color'], uniforms:['worldViewProjection',...ENV_UNIFORMS], samplers:['cloudTex'],
  });
  material.backFaceCulling=false; mesh.material=material; env.materials.push(material);
  const forest=createFarmInstances(scene,env,'farForest');
  let level='high', source=null;
  function updateForest() {
    if (!source) return;
    const rows=[], limit=level==='low'?0:level==='high'?4:2;
    for(let layer=0;layer<limit;layer++) for(let i=0;i<n;i+=7) {
      const d=32+layer*35+(i*17%23), [x,y,z]=point(i,d);
      if (ends.some(end=>Math.hypot(x-end.x,z-end.z)<45)) continue;
      rows.push({id:layer*n+i,source,x,y,z,yaw:(i*13%63)/10,scale:1.1+(i*7%9)/10});
    }
    forest.update(rows);
  }
  return {
    mesh,
    setQuality(value) { if(level!==value){level=value;updateForest();} },
    async loadForest() { const asset=await plantAssets.ensure('thong'); if(!scene.isDisposed && asset){source=asset.sources[2];updateForest();} },
  };
}
