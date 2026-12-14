import React, { useEffect, useRef, useState, useCallback } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  Droplets,
  AlertTriangle,
  Layers,
  ScanEye,
  Maximize2,
  Minimize2,
  RotateCcw,
  Move3d,
} from 'lucide-react';
import { createPipeSimTextures } from './three/pipeSimTextures';
import {
  buildUndergroundPipeScene,
  SimViewMode,
} from './three/buildUndergroundPipeScene';

interface PipeDiagram3DProps {
  isLeaking?: boolean;
  interactive?: boolean;
  onToggleLeak?: () => void;
}

export const PipeDiagram3D: React.FC<PipeDiagram3DProps> = ({
  isLeaking: controlledLeak = false,
  interactive = true,
  onToggleLeak,
}) => {
  const [internalLeak, setInternalLeak] = useState(false);
  const [viewMode, setViewMode] = useState<SimViewMode>('simulation');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPseudoFullscreen, setIsPseudoFullscreen] = useState(false);
  const [webglError, setWebglError] = useState(false);

  const isLeaking = onToggleLeak ? controlledLeak : internalLeak;

  const containerRef = useRef<HTMLDivElement>(null);
  const mountRef = useRef<HTMLDivElement>(null);

  // Mutable refs for live state inside Three.js animation loop without remounting
  const isLeakingRef = useRef(isLeaking);
  const viewModeRef = useRef<SimViewMode>(viewMode);
  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const defaultCameraPosRef = useRef<THREE.Vector3>(new THREE.Vector3(3.15, 2.35, 6.25));
  const defaultTargetRef = useRef<THREE.Vector3>(new THREE.Vector3(0.15, 0.05, 0.0));
  const isSoftwareGlRef = useRef(false);

  useEffect(() => {
    isLeakingRef.current = isLeaking;
  }, [isLeaking]);

  useEffect(() => {
    viewModeRef.current = viewMode;
  }, [viewMode]);

  const handleToggleLeak = useCallback(() => {
    if (onToggleLeak) {
      onToggleLeak();
    } else {
      setInternalLeak((prev) => !prev);
    }
  }, [onToggleLeak]);

  const handleResetView = useCallback(() => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;
    camera.position.copy(defaultCameraPosRef.current);
    controls.target.copy(defaultTargetRef.current);
    if (!isSoftwareGlRef.current) {
      controls.autoRotate = true;
    }
    controls.update();
  }, []);

  const handleToggleFullscreen = useCallback(async () => {
    const el = containerRef.current;
    if (!el) return;

    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {
        setIsFullscreen(false);
        setIsPseudoFullscreen(false);
      }
      return;
    }

    if (isPseudoFullscreen) {
      setIsPseudoFullscreen(false);
      setIsFullscreen(false);
      return;
    }

    if (el.requestFullscreen) {
      try {
        await el.requestFullscreen();
        return;
      } catch {
        // Fallback when iframe sandbox disallows native Fullscreen API
      }
    }
    setIsPseudoFullscreen(true);
    setIsFullscreen(true);
  }, [isPseudoFullscreen]);

  // Sync native fullscreen changes and Escape key for pseudo-fullscreen
  useEffect(() => {
    const onFullscreenChange = () => {
      const active = document.fullscreenElement === containerRef.current;
      setIsFullscreen(active || isPseudoFullscreen);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isPseudoFullscreen) {
        setIsPseudoFullscreen(false);
        setIsFullscreen(false);
      }
    };

    document.addEventListener('fullscreenchange', onFullscreenChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isPseudoFullscreen]);

  // Lock body scroll when pseudo-fullscreen is active
  useEffect(() => {
    if (isPseudoFullscreen) {
      const prev = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = prev;
      };
    }
  }, [isPseudoFullscreen]);

  // Mount Three.js scene once
  useEffect(() => {
    const mountEl = mountRef.current;
    if (!mountEl) return;

    // Software WebGL probe (SwiftShader / llvmpipe / WARP)
    const isSoftwareGl = (() => {
      try {
        const probeCanvas = document.createElement('canvas');
        const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();
    isSoftwareGlRef.current = isSoftwareGl;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const initialWidth = mountEl.clientWidth || 640;
    const initialHeight = mountEl.clientHeight || 420;
    renderer.setSize(initialWidth, initialHeight);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    mountEl.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
    };
    const handleContextRestored = () => {
      setWebglError(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    // Procedural Studio Environment Map
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    roomEnv.dispose();
    pmremGenerator.dispose();

    const textures = createPipeSimTextures(renderer.capabilities.getMaxAnisotropy());
    const rig = buildUndergroundPipeScene(textures, isSoftwareGl);
    rig.scene.environment = envTarget.texture;
    rig.camera.aspect = initialWidth / initialHeight;
    rig.camera.updateProjectionMatrix();

    cameraRef.current = rig.camera;
    defaultCameraPosRef.current.copy(rig.defaultCameraPos);
    defaultTargetRef.current.copy(rig.defaultTarget);

    // OrbitControls
    const controls = new OrbitControls(rig.camera, renderer.domElement);
    controls.target.copy(rig.defaultTarget);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.minDistance = 3.2;
    controls.maxDistance = 11.0;
    controls.minPolarAngle = 0.25;
    controls.maxPolarAngle = Math.PI * 0.56;
    controls.autoRotate = !isSoftwareGl;
    controls.autoRotateSpeed = 0.48;
    controls.update();
    controlsRef.current = controls;

    // Stop auto-rotation when user manually drags/zooms
    const stopAutoRotate = () => {
      controls.autoRotate = false;
    };
    controls.addEventListener('start', stopAutoRotate);

    if (!isSoftwareGl) {
      renderer.compile(rig.scene, rig.camera);
    }

    // ResizeObserver handles both hero column resizing and fullscreen transitions
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(1, Math.floor(entry.contentRect.width));
        const h = Math.max(1, Math.floor(entry.contentRect.height));
        rig.camera.aspect = w / h;
        rig.camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    resizeObserver.observe(mountEl);

    // Animation loop with Software-WebGL fenceSync pacing
    const clock = new THREE.Clock();
    let frameId = 0;
    let disposed = false;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(cb, 80);
      }
    }

    function tick() {
      if (disposed) return;
      const delta = clock.getDelta();
      const elapsed = clock.getElapsedTime();

      controls.update();
      rig.update(elapsed, delta, isLeakingRef.current, viewModeRef.current);
      renderer.render(rig.scene, rig.camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    if (isSoftwareGl) {
      tick();
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', stopAutoRotate);
      controls.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      rig.dispose();
      textures.dispose();
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === mountEl) {
        mountEl.removeChild(renderer.domElement);
      }
    };
  }, []);

  const isXray = viewMode === 'xray';

  return (
    <div
      ref={containerRef}
      className={
        isPseudoFullscreen
          ? 'fixed inset-0 z-50 w-screen h-screen bg-slate-950 flex flex-col overflow-hidden select-none'
          : `relative w-full overflow-hidden shadow-xl text-slate-100 border border-slate-800 bg-slate-950 ${
              isFullscreen
                ? 'h-screen w-screen rounded-none'
                : 'h-[400px] sm:h-[450px] lg:h-[490px] rounded-2xl'
            }`
      }
    >
      {/* Isolated WebGL Canvas Mount */}
      <div
        ref={mountRef}
        className="absolute inset-0 w-full h-full cursor-grab active:cursor-grabbing"
        aria-label="Interactive 3D Underground Pipe Leak Simulation"
      />

      {/* Fallback UI if WebGL unavailable */}
      {webglError && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-slate-900 p-6 text-center space-y-3">
          <Move3d className="w-10 h-10 text-cyan-400" />
          <div className="font-display font-bold text-lg text-white">
            3D WebGL Viewport Unavailable
          </div>
          <p className="text-xs text-slate-400 max-w-sm">
            Hardware-accelerated 3D graphics could not be initialized in this browser session.
          </p>
        </div>
      )}

      {/* Minimal Top HUD Strip (Solid dark surface — no backdrop-blur over WebGL) */}
      <div className="relative z-10 pointer-events-none flex items-center justify-between gap-3 px-4 pt-3.5 sm:px-5 sm:pt-4">
        <div className="pointer-events-auto inline-flex items-center gap-2.5 px-3 py-1.5 rounded-lg bg-slate-950/90 border border-slate-800 text-xs">
          <span className="font-display font-bold text-white tracking-tight">
            Underground Pipe Twin
          </span>
          <span className="text-slate-600" aria-hidden="true">
            ·
          </span>
          <span className={isXray ? 'text-cyan-300 font-mono font-medium' : 'text-emerald-300 font-mono font-medium'}>
            {isXray ? 'X-Ray Cutaway' : 'Soil Simulation'}
          </span>
          <span className="hidden sm:inline text-slate-600" aria-hidden="true">
            ·
          </span>
          <span
            className={`hidden sm:inline font-mono font-semibold ${
              isLeaking ? 'text-red-400' : 'text-slate-300'
            }`}
          >
            {isLeaking ? 'Leak Active' : 'Laminar Flow'}
          </span>
        </div>

        {/* Top-right compact drag hint + Fullscreen shortcut */}
        <div className="pointer-events-auto flex items-center gap-2">
          <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-950/85 border border-slate-800 text-[11px] font-mono text-slate-400">
            <Move3d className="w-3.5 h-3.5 text-cyan-400" />
            <span>Drag to orbit · Scroll to zoom</span>
          </span>
          <button
            type="button"
            onClick={handleToggleFullscreen}
            title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
            aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
            className="p-2 rounded-lg bg-slate-950/90 hover:bg-slate-900 border border-slate-800 hover:border-cyan-500/50 text-slate-200 hover:text-cyan-300 transition-colors cursor-pointer"
          >
            {isFullscreen ? (
              <Minimize2 className="w-4 h-4" />
            ) : (
              <Maximize2 className="w-4 h-4" />
            )}
          </button>
        </div>
      </div>

      {/* Unified Bottom Control Dock (Zero Center Occlusion) */}
      {interactive && (
        <div className="absolute bottom-3.5 left-1/2 -translate-x-1/2 z-10 w-max max-w-[94%]">
          <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2 px-2.5 py-2 rounded-xl bg-slate-950/92 border border-slate-800 shadow-2xl">
            {/* Mode Switcher: Simulation vs X-Ray */}
            <div
              className="flex items-center p-0.5 rounded-lg bg-slate-900 border border-slate-800"
              role="group"
              aria-label="Visualization Mode"
            >
              <button
                type="button"
                onClick={() => setViewMode('simulation')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === 'simulation'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Simulation</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('xray')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === 'xray'
                    ? 'bg-cyan-600 text-white shadow-xs'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <ScanEye className="w-3.5 h-3.5" />
                <span>X-Ray</span>
              </button>
            </div>

            <div className="h-5 w-px bg-slate-800 hidden sm:block" aria-hidden="true" />

            {/* Leak Toggle */}
            <button
              type="button"
              onClick={handleToggleLeak}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 border whitespace-nowrap shrink-0 cursor-pointer ${
                isLeaking
                  ? 'bg-red-600/25 text-red-200 border-red-500/50 hover:bg-red-600/35'
                  : 'bg-slate-900 text-slate-200 border-slate-700 hover:border-cyan-500/50 hover:text-cyan-200'
              }`}
            >
              {isLeaking ? (
                <>
                  <AlertTriangle className="w-3.5 h-3.5 text-red-400" />
                  <span>Restore Normal</span>
                </>
              ) : (
                <>
                  <Droplets className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Simulate Leak</span>
                </>
              )}
            </button>

            {/* Camera Reset */}
            <button
              type="button"
              onClick={handleResetView}
              title="Reset 3D Camera"
              aria-label="Reset 3D Camera"
              className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white text-xs font-medium transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Reset</span>
            </button>

            {/* Fullscreen Button inside Dock for easy mobile/desktop access */}
            <button
              type="button"
              onClick={handleToggleFullscreen}
              className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-cyan-300 text-xs font-medium transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isFullscreen ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Exit</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Fullscreen</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
