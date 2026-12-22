// Our input frames will come from here.
const videoElement = document.getElementsByClassName('input_video')[0];
const canvasElement = document.getElementsByClassName('output_canvas')[0];
const controlsElement = document.getElementsByClassName('control-panel')[0];
const canvasCtx = canvasElement.getContext('2d');

// We'll add this to our control panel later, but we'll save it here so we can
// call tick() each time the graph runs.
const fpsControl = new FPS();

// Optimization: Turn off animated spinner after its hiding animation is done.
const spinner = document.querySelector('.loading');
spinner.ontransitionend = () => {
  spinner.style.display = 'none';
};

const TRIANGULATION = FACEMESH_TESSELATION.map(edge => edge[0]);

TRIANGULATION.push(
  157, 154, 155, 173, 155, 133, 246, 33, 7, 163, 161, 246, 153, 158, 159, 144, 160, 161, 145, 159, 160, 158, 153, 154, 384, 398, 382, 382, 398, 362, 263, 466, 249, 390, 249, 466, 380, 374, 386, 373, 390, 388, 374, 373, 387, 385, 384, 381, 173, 157, 155, 7, 163, 246, 145, 153, 159, 163, 144, 161, 144, 145, 160, 157, 158, 154, 381, 384, 382, 388, 390, 466, 385, 380, 386, 387, 373, 388, 386, 374, 387, 380, 385, 381
);

const LIPS_INDICES = new Set([0, 11, 12, 13, 14, 146, 15, 16, 17, 178, 179, 180, 181, 183, 184, 185, 191, 267, 268, 269, 270, 271, 272, 291, 292, 302, 303, 304, 306, 307, 308, 310, 311, 312, 314, 315, 316, 317, 318, 319, 320, 321, 324, 325, 37, 375, 38, 39, 40, 402, 403, 404, 405, 407, 408, 409, 41, 415, 42, 61, 62, 72, 73, 74, 76, 77, 78, 80, 81, 82, 84, 85, 86, 87, 88, 89, 90, 91, 95, 96]);

function filterLandmarks(results) {
  const current = results.multiFaceLandmarks?.[0];
  const previous = lastResults?.multiFaceLandmarks?.[0];
  if (!current || !previous) return;

  // x is normalized by width and y by height, so convert dy into width units.
  const aspect = results.image.height / results.image.width;

  // weight = WEIGHT_AT_REF ^ (distance / REF_DISTANCE)
  const REF_DISTANCE = 0.01; // 1% of frame width
  const WEIGHT_AT_REF = 0.5; // share of the previous position at that distance
  const LIPS_FREEDOM = 1.4; // lips are 1.4x more free to move around

  for (let i = 0; i < current.length; i++) {
    const c = current[i];
    const p = previous[i];
    if (!p) continue;

    const distance = Math.hypot(c.x - p.x, (c.y - p.y) * aspect);
    const weight = Math.pow(
      WEIGHT_AT_REF / (LIPS_INDICES.has(i) ? LIPS_FREEDOM : 1),
      distance / REF_DISTANCE
    );

    current[i] = {
      ...c,
      x: (1 - weight) * c.x + weight * p.x,
      y: (1 - weight) * c.y + weight * p.y,
      z: (1 - weight) * c.z + weight * p.z
    };
  }
}

function onResults(results) {

  filterLandmarks(results);

  lastResults = results;

  // Draw the overlays.
  canvasCtx.save();
  canvasCtx.clearRect(0, 0, canvasElement.width, canvasElement.height);
  canvasCtx.drawImage(
      results.image, 0, 0, canvasElement.width, canvasElement.height);
  if (results.multiFaceLandmarks) {
    for (const landmarks of results.multiFaceLandmarks) {
      drawConnectors(
          canvasCtx, landmarks, FACEMESH_TESSELATION,
          {color: '#C0C0C070', lineWidth: 1});
      drawConnectors(
          canvasCtx, landmarks, FACEMESH_RIGHT_EYE,
          {color: '#FF3030', lineWidth: 5});
      drawConnectors(
          canvasCtx, landmarks, FACEMESH_RIGHT_EYEBROW,
          {color: '#FF3030', lineWidth: 5});
      drawConnectors(
          canvasCtx, landmarks, FACEMESH_LEFT_EYE,
          {color: '#30FF30', lineWidth: 5});
      drawConnectors(
          canvasCtx, landmarks, FACEMESH_LEFT_EYEBROW,
          {color: '#30FF30', lineWidth: 5});
      drawConnectors(
          canvasCtx, landmarks, FACEMESH_FACE_OVAL,
          {color: '#E0E0E0', lineWidth: 5});
      drawConnectors(
          canvasCtx, landmarks, FACEMESH_LIPS,
          {color: '#E0E0E0', lineWidth: 5});
    }
  }
  canvasCtx.restore();
}

const solutionOptions = {
  selfieMode: true,
  enableFaceGeometry: false,
  maxNumFaces: 1,
  refineLandmarks: false, // adds 10 iris landmarks (5 per eye), raising the total from 468 to 478 points
  minDetectionConfidence: 0.5,
  minTrackingConfidence: 0.5
};

const faceMesh = new FaceMesh({locateFile: (file) => {
  return `https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh@0.4/${file}`;
}});
faceMesh.setOptions(solutionOptions);
faceMesh.onResults(onResults);


  let run = false;

  const setOptions = function(options) {
    run = options.run;
    videoElement.classList.toggle('selfie', options.selfieMode);
    faceMesh.setOptions(options);
  };
  const exportButton = showControls(setOptions);

  let lastResults = null;

  navigator.mediaDevices.getUserMedia({

    audio: false,
    video: { facingMode: 'user' }

  }).then(function(stream) {

    videoElement.srcObject = stream;
    videoElement.onloadedmetadata = function() {
      const width = videoElement.videoWidth, height = videoElement.videoHeight;

      // MediaPipe Face Mesh input
      const input = { image: videoElement };

      [videoElement, canvasElement].forEach(function(element) {
        element.width = width; element.height = height;
      });

      const again =
        HTMLVideoElement.prototype.requestVideoFrameCallback
          ? function () { videoElement.requestVideoFrameCallback(loop); }
          : function () { requestAnimationFrame(loop); };

      const loop = function () {
        // Update the frame rate.
        fpsControl.tick();

        // try to detect a face in the video frame
        if (run) {
          faceMesh.send(input).then(again).catch(again);
        } else {
          again()
        }
      };

      loop();

      // Hide the spinner.
      document.body.classList.add('loaded');

      exportButton.onclick = function() {
        const firstFace = lastResults?.multiFaceLandmarks[0];
        if (!firstFace) return alert('Please detect some face first!');

        const N = 468;
        if (firstFace.length !== N) return alert('Face mesh has unexpected number of vertices!');

        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute( 'position', new THREE.BufferAttribute( new Float32Array( N * 3 ), 3 ) );
        geometry.setAttribute( 'uv', new THREE.BufferAttribute( new Float32Array( N * 2 ), 2 ) );

        const invAspect = height / width;
        const position = geometry.getAttribute( 'position' ).array;
        for (let i = 0, i3 = 0; i < N; i++, i3 += 3) {
          const p = firstFace[i];
          position[i3 + 0] = p.x;
          position[i3 + 1] = p.y * invAspect;
          position[i3 + 2] = p.z;
        }

        const uv = geometry.getAttribute( 'uv' ).array;
        for (let i = 0, i2 = 0; i < N; i++, i2 += 2) {
          const p = firstFace[i];
          uv[i2 + 0] = p.x;
          uv[i2 + 1] = 1 - p.y;
        }

        geometry.setIndex( new THREE.BufferAttribute( new Uint16Array( TRIANGULATION ), 1 ) );

        const material = new THREE.MeshBasicMaterial({/*
          // only needed for runtime 3D
          map: new THREE.Texture(lastResults.image)
        */});
        material.name = 'face';

        const mesh = new THREE.Mesh( geometry, material );
        mesh.name = 'face';

        // re-align the geometry
        const p = geometry.attributes.position,
          v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3();

        // https://raw.githubusercontent.com/tensorflow/tfjs-models/master/face-landmarks-detection/mesh_map.jpg, eyes and nose:
        v1.fromBufferAttribute(p, 33);
        v2.fromBufferAttribute(p, 1);
        v3.fromBufferAttribute(p, 263);

        v3.lerp(v1, 0.5);
        v1.sub(v3).normalize(); // = X direction
        v2.sub(v3).normalize(); // = Y direction

        const matrix = new THREE.Matrix4();
        matrix.makeBasis(v1, v2, v1.clone().cross(v2).normalize());
        matrix.setPosition(v3);
        matrix.invert();

        v1.set(1, 0, 0);
        v2.set(0, 1, 0);
        for(let i = 0; i < p.count; i++) {
          v3.fromBufferAttribute(p, i)
            .applyMatrix4(matrix) // re-align to eyes-nose frame
            .applyAxisAngle(v1, -2.234) // turn ~128° vertically
            .applyAxisAngle(v2, Math.PI) // turn 180° horizontally
          p.setXYZ(i, v3.x, v3.y, v3.z);
        }

        // export 3D model
        const zip = new JSZip();
        zip.file('face.obj', 'mtllib face.mtl\n' + THREE.OBJExporter.prototype.parse(mesh));
        zip.file('face.mtl', 'newmtl face\nKa 1.0 1.0 1.0\nKd 1.0 1.0 1.0\nKs 0.0 0.0 0.0\nTr 1.0\nillum 1\nNs 0.0\nmap_Kd face.jpg');
        zip.file('face.jpg', lastResults.image.toDataURL('image/jpeg', 0.98).match(/base64,(.*)$/)[1], { base64: true });

        const link = document.createElement('a');
        zip.generateAsync({ type: 'blob' }).then(function(blob) {
          link.href = URL.createObjectURL( blob );
          link.download = 'face.zip';
          link.dispatchEvent( new MouseEvent( 'click' ) );
        });
      };
    }
  });


function showControls(setOptions) {
// Present a control panel through which the user can manipulate the solution
// options.
new ControlPanel(controlsElement, solutionOptions)
    .add([
      new StaticText({title: 'MediaPipe Face Mesh'}),
      fpsControl,
      new Toggle({title: 'Detect Faces', field: 'run'}),
      new Toggle({title: 'Selfie Mode', field: 'selfieMode'}),
      new Slider({
        title: 'Max Number of Faces',
        field: 'maxNumFaces',
        range: [1, 4],
        step: 1
      }),
      new Slider({
        title: 'Min Detection Confidence',
        field: 'minDetectionConfidence',
        range: [0, 1],
        step: 0.01
      }),
      new Slider({
        title: 'Min Tracking Confidence',
        field: 'minTrackingConfidence',
        range: [0, 1],
        step: 0.01
      }),
      new StaticText({title: 'Export 3D Face'})
    ])
    .on(setOptions);

  const div = document.querySelectorAll('.control-panel .control-panel-text')[1];
  div.classList.add('button');
  return div;
}