export const filmShader = /* glsl */`
  uniform vec2 grade;
  uniform vec3 filmColor, filmLens;
  vec3 filmLook(vec3 color) {
    if (grade.x < .5 || grade.y <= 0.) return color;
    float y = dot(color, vec3(.2126, .7152, .0722));
    float mid = 4. * y * (1. - y);
    vec3 result;
    if (grade.x < 1.5) {
      vec3 split = mix(vec3(-.028, .009, .032), vec3(.069, .019, -.048), smoothstep(.06, .62, y));
      result = mix(vec3(y), color, 1.09) + split * mid + .075 * (y - .44) * mid;
    } else if (grade.x < 2.5) {
      result = mix(vec3(y), color, .86) * vec3(1.09, 1.01, .89) + vec3(.014, .009, .006) * (1. - y);
    } else if (grade.x < 3.5) {
      result = mix(vec3(y), color, .76) * vec3(.88, 1.01, 1.14) + vec3(.0, .009, .018) * mid;
    } else {
      result = vec3(y + .15 * (y - .38) * mid);
    }
    return mix(color, clamp(result, 0., 1.), grade.y);
  }

  vec3 filmGrade(vec3 color, vec2 uv) {
    if (filmColor.x != 0.) color *= vec3(1., 1., 1.) + filmColor.x * vec3(.24, -.031, -.34);
    color = filmLook(color);
    if (filmColor.y != 1. || filmColor.z != 1.) {
      float y = dot(color, vec3(.2126, .7152, .0722));
      color = mix(vec3(y), color, filmColor.y);
      // Bend the curve around middle grey, keeping black and white anchored.
      color *= 1. + (filmColor.z - 1.) * (y - .18) * (1. - y) * 2.4;
    }
    if (filmLens.x > 0.) {
      vec2 p = uv * 2. - 1.;
      color *= 1. - filmLens.x * .72 * smoothstep(.1, 2., dot(p, p));
    }
    if (filmLens.y > 0.) {
      vec3 p = fract(vec3(gl_FragCoord.xy, filmLens.z) * vec3(.1031, .1030, .0973));
      p += dot(p, p.yzx + 33.33);
      float noise = fract((p.x + p.y) * p.z) - .5;
      float y = clamp(dot(color, vec3(.2126, .7152, .0722)), 0., 1.);
      color += noise * filmLens.y * .24 * y * (1. - y);
    }
    return clamp(color, 0., 1.);
  }
`;

export const visualShader = /* glsl */`
  uniform float occlusion, contactLight, shaftLight, glow, shutter;
  uniform vec3 sunView;
  uniform vec2 sunUV;
  uniform mat4 previousClip;
  uniform sampler2D bloomMap;

  float viewDepth(vec2 uv) {
    return -perspectiveDepthToViewZ(texture2D(sceneDepth, uv).x, nearFar.x, nearFar.y);
  }

  vec3 viewPoint(vec2 uv, float z) {
    return vec3((uv * 2. - 1.) * vec2(inverseProjection[0].x, inverseProjection[1].y), -1.) * z;
  }

  bool inFrame(vec2 uv) {
    return all(greaterThan(uv, vec2(0.))) && all(lessThan(uv, vec2(1.)));
  }

  float localShadow(vec3 p) {
    if (occlusion + contactLight <= 0.) return 1.;
    vec3 n = cross(dFdx(p), dFdy(p));
    if (p.z < -110. || dot(n,n) < 1e-18) return 1.;
    n = normalize(n);
    vec2 focal = .5 / vec2(inverseProjection[0].x, inverseProjection[1].y);
    float shade = 0.;
    if (occlusion > 0.) {
      float radius = clamp(focal.y * .85 / (-p.z * pixelSize.y), 2., 32.);
      vec2 offset = radius * pixelSize;
      vec2 axis = vec2(.92388, .38268);
      for (int i = 0; i < 8; ++i) {
        vec2 uv = vUv + offset * axis * (.18 + .115 * float(i));
        vec3 delta = viewPoint(uv, viewDepth(uv)) - p;
        float len = length(delta);
        float horizon = max(0., dot(n,delta) - .0025 + p.z * .00012) / max(.001, len);
        shade += max(0., horizon - .07) * (1. - smoothstep(.08, 1.15, len));
        axis = mat2(-.73737,.67549,-.67549,-.73737) * axis;
      }
      shade *= occlusion * .28;
    }
    float lambert = dot(n, sunView);
    if (contactLight > 0. && lambert > .05 && p.z < -.15 && p.z > -65.) {
      for (int i = 1; i <= 6; ++i) {
        float stepLength = float(i*i) * .026;
        vec3 q = p + n * (.008 - .0005 * p.z) + sunView * stepLength;
        if (-q.z <= nearFar.x) break;
        vec2 uv = .5 + focal * q.xy / -q.z;
        if (!inFrame(uv)) break;
        float gap = -q.z - viewDepth(uv);
        float thickness = .09 + .24 * stepLength;
        if (gap > .004 - .0006 * p.z && gap < thickness) {
          shade += contactLight * .52 * smoothstep(.05, .35, lambert)
            * (1. - smoothstep(25., 65., -p.z)) * (1. - smoothstep(.1, 1., stepLength));
          break;
        }
      }
    }
    return 1. - min(.55, shade) * (1. - smoothstep(60., 110., -p.z));
  }

  vec3 cameraBlur(vec3 scene, vec3 p, float indoorDepth) {
    if (shutter <= 0. || p.z < -nearFar.y || -p.z <= max(1., indoorDepth)) return scene;
    vec4 previous = previousClip * vec4(p, 1.);
    if (previous.w <= 0.) return scene;
    vec2 velocity = (.5 + .5 * previous.xy / previous.w - vUv) * shutter / pixelSize;
    float speed = length(velocity);
    if (speed < .45) return scene;
    velocity *= pixelSize * min(1., 18. / speed) * smoothstep(1., 4., -p.z);
    if (interiorActive) {
      // Include the antialiased edge of window frames and poles in the cabin mask.
      vec2 edge = velocity * .5 + 1.5 * pixelSize * sign(velocity);
      if (min(viewDepth(vUv - edge), viewDepth(vUv + edge)) <= indoorDepth) return scene;
    }
    vec3 sum = scene * 2.;
    float total = 2.;
    for (int i = 1; i <= 6; ++i) {
      float t = (float(i) - 3.5) / 5.;
      vec2 uv = vUv + velocity * t;
      float depth = viewDepth(uv);
      if (depth <= indoorDepth) return scene;
      float weight = (1. - abs(t)) * (1. - smoothstep(.03, .18, abs(depth + p.z) / -p.z));
      sum += texture2D(sceneColor, uv).rgb * weight;
      total += weight;
    }
    return sum / total;
  }

  vec3 lightShafts(vec3 ray, float reach, float indoor) {
    float cosine = clamp(dot(ray, sunDirection), 0., 1.);
    if (shaftLight <= 0. || reach <= indoor || cosine < .56) return vec3(0.);
    vec2 disc = max(pixelSize, .0028 / vec2(inverseProjection[0].x, inverseProjection[1].y));
    float source = .25 * (step(1., texture2D(sceneDepth, sunUV + vec2(disc.x, 0.)).r)
      + step(1., texture2D(sceneDepth, sunUV - vec2(disc.x, 0.)).r)
      + step(1., texture2D(sceneDepth, sunUV + vec2(0., disc.y)).r)
      + step(1., texture2D(sceneDepth, sunUV - vec2(0., disc.y)).r));
    if (source <= 0.) return vec3(0.);
    float visibility = 0., weight = 1.;
    vec2 stepUV = (sunUV - vUv) / 12.;
    vec2 uv = vUv;
    for (int i = 0; i < 12; ++i) {
      uv += stepUV;
      if (!inFrame(uv)) break;
      float gap = step(1., texture2D(sceneDepth, uv).r);
      visibility += gap * weight;
      weight *= .91;
    }
    float facing = smoothstep(.56, 1., cosine) / (1. + 24. * (1. - cosine));
    float path = 1. - exp(-.032 * max(0., reach - indoor));
    // Integrate cloud transmittance in the air between the cabin and the visible surface.
    float scatter = 1.;
    if (cloudsEnabled && sunDirection.y > .025 && altitude < cloudBase) {
      float layer = cloudBase + 150.;
      vec2 slope = sunDirection.xz / sunDirection.y;
      vec2 start = phase + slope * (layer - altitude);
      vec2 stepRay = ray.xz - ray.y * slope;
      float lengthInAir = min(450., reach - indoor);
      for (int i = 0; i < 4; ++i) {
        float t = indoor + (float(i) + .5) * lengthInAir * .25;
        float density = densityAt(start + stepRay * t, layer);
        scatter -= .22 * density * (1. - smoothstep(cloudBase, layer, altitude + t * ray.y));
      }
    }
    return sunColor * (.044 * source * shaftLight * visibility * facing * path * scatter * (1. - immersion));
  }

  ${filmShader}
`;
