import { MeshStandardMaterial, Vector4 } from 'three';
import { DEFAULT_OPTIONS, type WorldOptions } from '../world/WorldOptions';
import { roadProfile } from './RoadProfile';
import { PavementTextures, pavementNormal, pavementPars, pavementRoughness } from './PavementTextures';

export function createRoadMaterial(options: Readonly<WorldOptions> = DEFAULT_OPTIONS,
  access = Array.from({ length: 4 }, () => new Vector4(-1, -1, -1, -1)), direction = { value: 1 },
  parkingAccess = Array.from({ length: 4 }, () => new Vector4(-1, -1, 0, 0)), textures = new PavementTextures()): MeshStandardMaterial {
  const profile = roadProfile(options);
  const material = new MeshStandardMaterial({ roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  textures.attach(material);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, textures.uniforms);
    shader.uniforms.highway = { value: options.roadType === 'highway' ? 1 : 0 };
    shader.uniforms.roadHalfWidth = { value: profile.width / 2 };
    shader.uniforms.roadCenter = { value: profile.centers.at(-1)! };
    shader.uniforms.roadLanes = { value: options.roadLanes };
    shader.uniforms.oneWay = { value: options.oneWay ? 1 : 0 };
    shader.uniforms.roadDirection = direction;
    shader.uniforms.serviceAccess = { value: access };
    shader.uniforms.parkingAccess = { value: parkingAccess };
    shader.vertexShader = `attribute float tunnelLight; varying float vTunnelLight; attribute float seasonExposure; varying float vSeasonExposure; attribute vec2 roadAccess; varying vec2 vRoadAccess; varying vec2 vRoadUv;\n${shader.vertexShader}`
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvTunnelLight = tunnelLight; vSeasonExposure = seasonExposure; vRoadUv = uv; vRoadAccess = roadAccess;');
    shader.fragmentShader = `varying float vTunnelLight; varying float vSeasonExposure; varying vec2 vRoadAccess; varying vec2 vRoadUv;\nuniform float highway;\nuniform float roadHalfWidth;\nuniform float roadCenter;\nuniform float roadLanes;\nuniform float oneWay;\nuniform float roadDirection;\nuniform vec4 serviceAccess[4];\nuniform vec4 parkingAccess[4];\n${shader.fragmentShader}`.replace('#include <color_fragment>', `
      #include <color_fragment>
      float lateral = abs(abs(vRoadUv.x) - roadCenter);
      float localX = vRoadUv.x - sign(vRoadUv.x) * roadCenter;
      float laneWidth = roadHalfWidth * 2.0 / roadLanes;
      float laneCenter = (floor((localX + roadHalfWidth) / laneWidth) + 0.5) * laneWidth - roadHalfWidth;
      float aa = max(fwidth(vRoadUv.x), 0.015);
      float rampOpening = mix(vRoadAccess.x, vRoadAccess.y, step(0.0, vRoadUv.x)) * step(roadCenter, abs(vRoadUv.x));
      float shoulder = smoothstep(roadHalfWidth - aa, roadHalfWidth + aa, lateral) * (1.0 - rampOpening);
      vec4 asphalt = texture2D(pavementAsphalt, vRoadUv * 0.5);
      vec4 concrete = texture2D(pavementConcrete, vRoadUv * 0.5);
      vec4 surfaceTexel = mix(asphalt, concrete, shoulder);
      vec3 surface = surfaceTexel.rgb;
      float surfaceRelief = pavementRelief(surfaceTexel, vRoadUv);
      float trackOffset = (abs(localX - laneCenter) - 0.72) / 0.24;
      float wheelTrack = exp(-trackOffset * trackOffset) * (1.0 - shoulder);
      float surfaceWet = pavementWetness * vSeasonExposure * (0.95 - wheelTrack * 0.22 - shoulder * 0.16);
      surface *= 1.0 - wheelTrack * 0.09;
      float seam = 1.0 - smoothstep(0.018, 0.018 + aa, abs(lateral - roadHalfWidth * 0.96));
      surface *= 1.0 - seam * 0.18 * (1.0 - smoothstep(0.04, 0.4, length(fwidth(vRoadUv))));
      float gutter = smoothstep(roadHalfWidth + 0.85 - aa, roadHalfWidth + 0.85 + aa, lateral) * (1.0 - rampOpening);
      float fade = max(0.01, fwidth(vRoadUv.y));
      float joint = (1.0 - smoothstep(0.015, max(0.025, fade), abs(mod(vRoadUv.y + 3.0, 6.0) - 3.0))) * min(1.0, 0.04 / fade);
      float channel = (1.0 - smoothstep(.025, .025 + aa, abs(lateral - roadHalfWidth - .91))) * min(1.0, .06 / aa);
      float drain = 1.0 - smoothstep(.42, .42 + fade, abs(mod(vRoadUv.y + 12., 24.) - 12.));
      float slats = smoothstep(.018, .018 + .5 * fade, abs(mod(vRoadUv.y, .09) - .045));
      drain *= (1.0 - smoothstep(.11, .11 + aa, abs(lateral - roadHalfWidth - 1.045))) * (1.0 - smoothstep(.04, .5, fade));
      surface = mix(surface, concrete.rgb * 1.15 * (1.0 - joint * .23 - channel * .36), gutter);
      surface = mix(surface, vec3(.065, .076, .08) * (.28 + .72 * slats), gutter * drain);
      surfaceRelief -= gutter * (.006 * channel + .004 * joint + .005 * drain * (1.0 - slats));
      float edge = 1.0 - smoothstep(0.065 - aa, 0.065 + aa, abs(lateral - roadHalfWidth + 0.35));
      float opening = 0.0;
      for (int i = 0; i < 4; i++) {
        vec4 access = serviceAccess[i];
        opening = max(opening, max(step(access.x, vRoadUv.y) * step(vRoadUv.y, access.y), step(access.z, vRoadUv.y) * step(vRoadUv.y, access.w)));
      }
      float outerAccess = opening * (roadCenter > 0.01 ? step(roadCenter, abs(vRoadUv.x)) : step(0.0, vRoadUv.x));
      edge *= 1.0 - outerAccess * (1.0 - highway);
      for (int i = 0; i < 4; i++) {
        vec4 access = parkingAccess[i];
        float entry = step(access.x, vRoadUv.y) * step(vRoadUv.y, access.y) * step(0.5, sign(vRoadUv.x) * access.z);
        edge *= 1.0 - entry * step(roadCenter, abs(vRoadUv.x));
        opening = max(opening, entry);
      }
      float divider = 0.0;
      for (int i = 1; i < 4; i++) {
        if (float(i) < roadLanes && !(oneWay < 0.5 && roadCenter < 0.01 && float(i) == roadLanes * 0.5))
          divider = max(divider, 1.0 - smoothstep(0.065 - aa, 0.065 + aa, abs(localX + roadHalfWidth - float(i) * laneWidth)));
      }
      float center = (1.0 - oneWay) * (1.0 - step(0.01, roadCenter)) * (1.0 - smoothstep(0.055 - aa, 0.055 + aa, abs(abs(localX) - 0.12)));
      float period = mix(12.0, 15.0, highway);
      float along = abs(mod(vRoadUv.y, period) - period * 0.5);
      float dash = 1.0 - smoothstep(2.0 + highway - fade, 2.0 + highway + fade, along);
      float mergeDash = 1.0 - smoothstep(1.25 - fade, 1.25 + fade, abs(mod(vRoadUv.y, 5.0) - 2.5));
      edge *= 1.0 - max(rampOpening, outerAccess) * (1.0 - mergeDash);
      float lineCoverage = min(1.0, 0.13 / aa);
      edge *= lineCoverage;
      center *= lineCoverage;
      divider *= lineCoverage;
      float yellow = roadCenter > 0.01 ? step(abs(vRoadUv.x), roadCenter) * edge : center;
      vec3 marking = mix(vec3(0.83, 0.82, 0.72), vec3(0.95, 0.61, 0.12), yellow);
      diffuseColor.rgb = mix(surface, marking, max(edge, max(center, divider * dash)));
      float stud = (1.0 - smoothstep(0.045, 0.045 + aa, abs(lateral - roadHalfWidth + 0.65)))
        * (1.0 - smoothstep(0.07, 0.07 + fwidth(vRoadUv.y), abs(mod(vRoadUv.y + 6.0, 12.0) - 6.0))) * (1.0 - opening) * (1.0 - rampOpening) * min(1.0, 0.15 / fade);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.7, 0.44), stud);
      float lane = abs(localX - laneCenter) + 2.0 * step(roadHalfWidth, lateral);
      float arrowDirection = oneWay > 0.5 ? roadDirection : sign(vRoadUv.x);
      float spacing = mix(2000.0, 500.0, highway);
      float arrowY = (mod(vRoadUv.y + spacing * 0.5, spacing) - spacing * 0.5) * arrowDirection;
      float shaft = (1.0 - smoothstep(0.16, 0.16 + aa, lane)) * step(-4.5, arrowY) * step(arrowY, 1.4);
      float headWidth = max(0.0, (3.8 - arrowY) * 0.34);
      float head = (1.0 - smoothstep(headWidth, headWidth + aa, lane)) * step(0.2 + highway * (1.2 - lane), arrowY) * step(arrowY, 3.8);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.83, 0.82, 0.72), max(shaft, head));
      float rumble = step(roadHalfWidth + 0.25, lateral) * step(lateral, roadHalfWidth + 0.8) * step(mod(vRoadUv.y, 1.3), 0.15) * (1.0 - rampOpening);
      diffuseColor.rgb *= 1.0 - rumble * 0.3 * (1.0 - smoothstep(0.2, 1.0, fwidth(vRoadUv.y)));
      if (roadCenter > 0.01) {
        float dividerDistance = abs(abs(vRoadUv.x) - 1.8);
        if (abs(vRoadUv.x) < 2.0) diffuseColor.rgb = concrete.rgb * (0.75 - 0.2 * joint);
        diffuseColor.rgb *= 0.55 + 0.45 * smoothstep(0.15, 0.62, dividerDistance);
      }
      float paintMask = max(max(edge, center), max(divider * dash, max(shaft, head)));
      float markingReflectance = max(stud, paintMask);
      surfaceRelief *= 1.0 - 0.8 * paintMask;
      vec2 runoffUV = vRoadUv;
      float retention = (1.0 - shoulder) * (1.0 - markingReflectance) * (1.0 - 0.82 * wheelTrack);
    `).replace('#include <lights_fragment_end>', `
      #include <lights_fragment_end>
      if (vTunnelLight > 0.0) {
        float offset = lateral - (roadHalfWidth + 1.95) * .5;
        float wash = (.17 + .65 * vTunnelLight) / (1.0 + .045 * offset * offset);
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1., .81, .59) * wash * (1.0 - vSeasonExposure);
      }
      totalEmissiveRadiance += diffuseColor.rgb * markingReflectance * min(1.8, length(reflectedLight.directDiffuse) * 2.0);
    `).replace('#include <roughnessmap_fragment>', pavementRoughness).replace('#include <normal_fragment_maps>', pavementNormal);
    shader.fragmentShader = pavementPars + shader.fragmentShader;
  };
  material.customProgramCacheKey = () => 'cloud-roads-asphalt';
  return material;
}
