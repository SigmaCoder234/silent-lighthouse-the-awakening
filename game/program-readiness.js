// Each compile batch uses the same target, light rig, fog and environment as
// the corresponding draw. Waiting on KHR leaves the event loop free for input.
export const paint = () => new Promise(resolve => requestAnimationFrame(() => resolve()));

export async function waitForSubmittedFrame(gl) {
  if (!gl.fenceSync) return;
  const fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
  if (!fence) throw new Error('Не удалось подготовить первый кадр WebGL');
  try {
    gl.flush();
    let status;
    while ((status=gl.clientWaitSync(fence,0,0))===gl.TIMEOUT_EXPIRED) await paint();
    if (status===gl.WAIT_FAILED) throw new Error('Первый кадр WebGL не готов');
  } finally { gl.deleteSync(fence); }
}

function shapeKey(object) {
  const {attributes:a,morphAttributes:m}=object.geometry;
  return [object.type,!!object.isInstancedMesh,!!object.instanceColor,!!object.isSkinnedMesh,!!object.isBatchedMesh,
    a.color?.itemSize??0,!!a.tangent,!!a.uv1,!!a.uv2,!!a.uv3,
    m.position?.length??0,m.normal?.length??0,m.color?.length??0].join('/');
}

// Called inside the real monitor view, while its light rig, visibility, camera
// and linear output target are active. Copy inputs before restoring the live eye.
export function consoleFeedPrograms(three, view) {
  const {scene,beamCamera:camera,consoleFeedTarget:target}=view;
  if(scene.matrixWorldAutoUpdate)scene.updateMatrixWorld();
  if(!camera.parent && camera.matrixWorldAutoUpdate)camera.updateMatrixWorld();
  const projection=new three.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  const frustum=new three.Frustum().setFromProjectionMatrix(projection);
  const lighting=new three.Scene(),seen=new Map(),jobs=[];
  lighting.fog=scene.fog;lighting.environment=scene.environment;
  scene.traverseVisible(object=>{
    if(!object.layers.test(camera.layers))return;
    if(object.isLight){lighting.add(object.clone(false));return;}
    if(!object.geometry || !object.material || object.frustumCulled && !frustum.intersectsObject(object))return;
    const sources=Array.isArray(object.material)
      ? object.geometry.groups.map(group=>object.material[group.materialIndex]) : [object.material];
    for(const source of sources) {
      if(!source?.visible)continue;
      const material=view.shaderManager.material(source),shape=shapeKey(object);
      let shapes=seen.get(material);
      if(!shapes)seen.set(material,shapes=new Set());
      if(shapes.has(shape))continue;
      shapes.add(shape);
      const proxy=Object.create(object);
      proxy.children=[];proxy.material=material;
      jobs.push([proxy,camera,lighting,target]);
    }
  });
  return jobs;
}

// Each rebuilt chunk supplies its actual objects. Geometry may have fresh GPU
// buffers while needing exactly the same program as the previous visit.
export function* indexIslandPrograms(root) {
  const inputs=[],seen=new Map(),stack=[root];
  let count=0;
  while(stack.length) {
    const node=stack.pop();
    for(const child of node.children)stack.push(child);
    if(node.material && node.geometry) {
      const flags=shapeKey(node);
      const key=[flags,node.layers.mask,!!node.castShadow,node.customDepthMaterial?.uuid??''].join('|');
      for(const source of Array.isArray(node.material)?node.material:[node.material]){
        let shapes=seen.get(source);
        if(!shapes)seen.set(source,shapes=new Set());
        if(!shapes.has(key)){shapes.add(key);inputs.push({object:node,source,flags});}
      }
    }
    if(++count%16===0)yield 'shader inputs';
  }
  return inputs;
}

export async function preparePrograms(three, view, roots, progress, transition, feedJobs=[]) {
  const gl=view.gl, post=view.post, camera=view.camera;
  const unique = new Map(), pending=[];
  const streamed=transition?.streamed===true;
  const flagsFor=new Map();
  const depths = gl.shadowMap.enabled && !transition ? (view.warmDepthMaterials ??= [three.BackSide,three.FrontSide].map(side =>
    new three.MeshDepthMaterial({depthPacking:three.RGBADepthPacking,side}))) : [];
  // r160's shadow traversal also tests the drawing camera's layers. A proxy
  // reserved for CPU interaction cannot draw from the eye or the console feed.
  const cameraMask=camera.layers.mask | (view.beamCamera?.layers.mask??0);
  const collect = (object, material, flags) => {
    if (!object?.geometry || !material?.visible) return;
    flags??=shapeKey(object);
    let seen=unique.get(material);
    if (!seen) unique.set(material,seen=new Set());
    if (seen.has(flags)) return;
    seen.add(flags);
    // Three inspects the source object's geometry and instance flags. A shallow
    // facade avoids reparenting live children or copying their instance buffers.
    const proxy=Object.create(object);
    proxy.children=[];
    proxy.geometry=object.geometry;
    proxy.material=material;
    pending.push(proxy);
    if(streamed)flagsFor.set(proxy,flags);
  };
  const disabled=new Set();
  const features=view.shaderManager.options;
  if (view.sky?.mesh?.visible===false) disabled.add(view.sky.mesh);
  if (features && !features.volume) {
    disabled.add(view.volumeMesh);
    disabled.add(view.bowShaft?.mesh);
  }
  if (features && !features.fog) for (const layer of view.fogLayers ?? []) disabled.add(layer.mesh);
  if (features && !features.particles) {
    disabled.add(view.streakLines);
    disabled.add(view.rain?.mesh);
    disabled.add(view.survivalView?.contacts?.mesh);
    for (const puff of view.smoke ?? []) disabled.add(puff.mesh);
  }
  const collectNode=(object,source,flags)=>{
    if (disabled.has(object)) return;
    if (!object.material || !object.geometry || !(object.layers.mask & cameraMask)) return;
    for (const material of source?[source]:Array.isArray(object.material) ? object.material : [object.material]) {
      collect(object,view.shaderManager.material(material),flags);
      if (transition && gl.shadowMap.enabled && object.castShadow && material?.visible)
        collect(object,shadowMaterial(three,view,object,material),flags);
    }
    if (object.castShadow) for (const depth of depths) collect(object,depth);
  };
  if(streamed){
    let slice=performance.now();
    const inputs=transition.inputs;
    const stack=inputs?null:roots.slice();
    let index=0;
    while(inputs?index<inputs.length:stack.length){
      if(inputs){
        const {object,source,flags}=inputs[index++];
        collectNode(object,source,flags);
      }else{
        const object=stack.pop();
        collectNode(object);
        for(const child of object.children)stack.push(child);
      }
      if(performance.now()-slice>=1.5){
        await paint();
        if(transition.cancelled())return;
        slice=performance.now();
      }
    }
  }else{
    for (const root of roots) root.traverse(collectNode);
    collect(view.consoleTarget,view.consoleFeedMaterial);
    collect(view.consoleTarget,view.shaderManager.material(view.consoleIdleMaterial));
  }

  const run = (group, camera, scene, target) => {
    const previous=gl.getRenderTarget();
    gl.setRenderTarget(target);
    try {
      return typeof gl.compileAsync === 'function' ? gl.compileAsync(group,camera,scene) :
        Promise.resolve(gl.compile(group,camera,scene));
    } finally { gl.setRenderTarget(previous); }
  };
  if (transition) {
    // Keep the requested lighting and target configuration independent of the
    // live scene. Only lights affect compile()'s traversal of the target scene.
    const lights=[],lightKeys=[];
    const visibleLight=object=>{
      if(object.isLight && object.layers.test(camera.layers)){
        lights.push(object);
        if(streamed)lightKeys.push([object.type,!!object.castShadow,!!object.map].join('/'));
      }
    };
    // Take one coherent snapshot after the last material yield. Lights may be
    // reparented or toggled on any intervening frame. Cloning is deferred.
    view.scene.traverseVisible(visibleLight);
    const shadowed=gl.shadowMap.enabled;
    const target=post.enabled ? post.sceneTarget : post.directAA ? post.aaTarget : null;
    const jobs=feedJobs.slice(),accepted=[],batches=new Map();
    // Three retains a compiled program per effective material and geometry
    // variant. Only reuse readiness measured under the same light/target recipe.
    let cache,recipe;
    if(streamed){
      if(view.streamProgramOptions!==features || view.streamProgramRenderer!==gl || view.streamProperties!==gl.properties){
        view.streamProgramOptions=features;view.streamProgramCache=new WeakMap();
        view.streamProgramRenderer=gl;view.streamProperties=gl.properties;
      }
      cache=view.streamProgramCache??=new WeakMap();
      recipe=[lightKeys.sort().join(','),shadowed,gl.shadowMap.type,gl.toneMapping,
        gl.outputColorSpace,target?.texture?.colorSpace,target?.texture?.type,target?.texture?.uuid,
        gl.localClippingEnabled,gl.clippingPlanes?.length,gl._useLegacyLights,camera.type,
        cameraMask,camera.projectionMatrix?.elements?.join(','),view.scene.fog?.isFogExp2??false,
        !!view.scene.fog,view.scene.environment?.uuid??''].join('|');
    }
    if (post.enabled && !streamed) {
      for (const material of [post.compositeMaterial,...(post.useBloom ? [post.brightMaterial,post.blurMaterial] : [])])
        jobs.push([new three.Mesh(post.quad.geometry,material),post.camera,post.scene,material===post.compositeMaterial ? null : post.brightTarget]);
    } else if (post.directAA && !streamed) {
      const material=post.useFxaa ? post.directFxaaMaterial : post.aaMaterial;
      jobs.push([new three.Mesh(post.quad.geometry,material),post.camera,post.scene,null]);
    }
    for (const proxy of pending) {
      if(streamed){
        const material=proxy.material,key=recipe+'|'+flagsFor.get(proxy);
        let record=cache.get(material);
        const props=gl.properties?.get(material),bound=props?.programs,required=record?.keys.get(key);
        if(bound?.size && required && record.bound?.deref()===bound){
          // A real r160 draw of two-sided shoreline foam increments version
          // twice too. Accept only the version already consumed by setProgram
          // and the exact front program observed for this same input recipe.
          const drewFoam=material.userData?.surfaceSlot==='archipelago.foam' && material.transparent &&
            material.side===three.DoubleSide && !material.forceSinglePass && required.front!==undefined &&
            props.__version===material.version && props.currentProgram?.id===required.front;
          if((record.version===material.version || drewFoam) &&
             required.callback===material.onBeforeCompile && required.shaderKey===material.customProgramCacheKey?.() &&
             required.programs.every(([name,id])=>bound.has(name) && (bound.get(name)?.id??bound.get(name))===id))continue;
        }
        if(!record || record.version!==material.version){
          record={version:material.version,keys:new Map()};cache.set(material,record);
        }
        let batch=batches.get(material);
        if(!batch)batches.set(material,batch={record,version:material.version,valid:true,keys:[]});
        proxy.streamReady={key,callback:material.onBeforeCompile,shaderKey:material.customProgramCacheKey?.()};
        batch.keys.push(proxy.streamReady);
      }
      accepted.push(proxy);
    }
    if(streamed && !accepted.length){transition.resume();return;}
    const lighting=new three.Scene();lighting.fog=view.scene.fog;lighting.environment=view.scene.environment;
    for(const light of lights)lighting.add(light.clone(false));
    const shadowLighting=lighting.clone();shadowLighting.fog=null;shadowLighting.environment=null;
    for(const proxy of accepted)jobs.push([proxy,camera,proxy.material.isMeshDepthMaterial?shadowLighting:lighting,target,batches.get(proxy.material)]);
    transition.resume();
    await prepareWhileRendering(view,jobs,shadowed,progress,transition.cancelled);
    if(!transition.cancelled())for(const [material,batch] of batches){
      const bound=gl.properties?.get(material)?.programs;
      if(!batch.valid || material.version!==batch.version || !bound?.size)continue;
      const record=batch.record;
      if(record.bound?.deref()!==bound)record.keys.clear();
      record.bound=new WeakRef(bound);
      record.version=batch.version;
      const required=Array.from(bound,([name,program])=>[name,program?.id??program]);
      for(const ready of batch.keys){ready.programs=required;record.keys.set(ready.key,ready);}
      while(record.keys.size>16)record.keys.delete(record.keys.keys().next().value);
    }
    return;
  }
  if (post.enabled) {
    const fx = [post.compositeMaterial,...(post.useBloom ? [post.brightMaterial,post.blurMaterial] : [])];
    await Promise.all(fx.map(material => {
      const mesh=new three.Mesh(post.quad.geometry,material);
      return run(mesh,post.camera,post.scene,material===post.compositeMaterial ? null : post.brightTarget);
    }));
  } else if (post.directAA) {
    const material=post.useFxaa ? post.directFxaaMaterial : post.aaMaterial;
    await run(new three.Mesh(post.quad.geometry,material),post.camera,post.scene,null);
  }
  const jobs=[];
  let sliceStarted=performance.now();
  for (let i=0; i<pending.length; i+=24) {
    const batch = new three.Group();
    batch.children = pending.slice(i,i+24);
    jobs.push(run(batch,camera,view.scene,post.enabled ? post.sceneTarget : post.directAA ? post.aaTarget : null));
    progress(Math.min(i+24,pending.length),pending.length);
    if (performance.now()-sliceStarted>=4) {
      await paint();
      sliceStarted=performance.now();
    }
  }
  await Promise.all(jobs);
  // Two-sided transparent materials can own several variants.
  if (gl.extensions.has('KHR_parallel_shader_compile')) {
    while (gl.info.programs.some(program => !program.isReady())) await paint();
  }
  // r160 reflects attributes and uniforms on first draw, even after compileAsync.
  // Do the driver queries here, once per live program, in short batches.
  const reflected = view.reflectedPrograms ??= new WeakSet();
  let batchStart=performance.now();
  for (const program of gl.info.programs) {
    if (reflected.has(program)) continue;
    program.getUniforms();
    program.getAttributes();
    reflected.add(program);
    if (performance.now()-batchStart>4) { await paint(); batchStart=performance.now(); }
  }
  if(feedJobs.length)await prepareWhileRendering(view,feedJobs,gl.shadowMap.enabled,progress,()=>false);
}

// The PCF shadow pass draws without scene fog. Its depth material inherits
// the caster's texture channels and shadow side (WebGLShadowMap, Three r160).
function shadowMaterial(three,view,object,source) {
  if (object.customDepthMaterial) return object.customDepthMaterial;
  const side=source.shadowSide ?? [three.BackSide,three.FrontSide,three.DoubleSide][source.side];
  const fields=['map','alphaMap','displacementMap'];
  const key=[side,source.alphaTest>0,...fields.map(k=>source[k]?.channel ?? -1)].join('/');
  const variants=view.shadowDepthVariants ??= new Map();
  if (!variants.has(key)) {
    const material=new three.MeshDepthMaterial({depthPacking:three.RGBADepthPacking,side,alphaTest:source.alphaTest});
    for (const field of fields) material[field]=source[field] ?? null;
    variants.set(key,material);
  }
  return variants.get(key);
}

async function prepareWhileRendering(view,jobs,shadowed,progress,cancelled) {
  const gl=view.gl, outstanding=new Set();
  const context=gl.getContext();
  const parallel=gl.extensions.has('KHR_parallel_shader_compile');
  const limit=parallel ? 2 : 1;
  const reflected=view.reflectedPrograms ??= new WeakSet();
  const retire=()=>{
    for (const program of outstanding) {
      if (parallel && !program.isReady()) continue;
      // r160 fetches three driver logs synchronously even after a successful
      // link. Query the actual link result first and retain its full diagnostic
      // path for failures. Uniform/attribute locations still come from Three.
      const debug=gl.debug;
      const inspect=debug?.checkShaderErrors===true && program.program;
      const linked=inspect ? context.getProgramParameter(program.program,context.LINK_STATUS) : null;
      if(linked===true)debug.checkShaderErrors=false;
      try{
        program.getUniforms();
        program.getAttributes();
        if(linked===false)throw new Error('Ошибка связывания программы WebGL');
      }finally{
        if(linked===true)debug.checkShaderErrors=true;
      }
      reflected.add(program);
      outstanding.delete(program);
      break;
    }
  };
  let slice=performance.now();
  for (const [index,[object,camera,lighting,target,batch]] of jobs.entries()) {
    const count=gl.info.programs.length, previousTarget=gl.getRenderTarget(), previousShadow=gl.shadowMap.enabled;
    try {
      gl.shadowMap.enabled=shadowed;
      gl.setRenderTarget(target);
      if(batch && batch.version!==object.material.version)batch.valid=false;
      gl.compile(object,camera,lighting);
      // r160 changes a two-sided transparent material's version twice inside
      // compile. External changes between submissions invalidate the batch.
      if(batch){
        batch.version=object.material.version;
        object.streamReady.front=gl.properties?.get(object.material)?.currentProgram?.id;
      }
    } finally {
      gl.setRenderTarget(previousTarget);
      gl.shadowMap.enabled=previousShadow;
    }
    for (let i=count;i<gl.info.programs.length;i++) outstanding.add(gl.info.programs[i]);
    if (outstanding.size>=limit || performance.now()-slice>=3 || index===jobs.length-1) {
      progress(index+1,jobs.length);
      if (outstanding.size) context.flush();
      do {
        await paint();
        if (context.isContextLost()) throw new Error('Потерян контекст WebGL');
        retire();
      } while (outstanding.size && (cancelled() || index===jobs.length-1 || outstanding.size>=limit));
      if (cancelled()) return;
      slice=performance.now();
    }
  }
}
