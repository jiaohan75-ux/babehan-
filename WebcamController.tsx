import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { IMAGES } from '../constants';

// We need to define types for the globally loaded MediaPipe libraries
declare global {
  interface Window {
    vision: any;
  }
}

export const WebcamController: React.FC = () => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const { 
    setChaosLevel, 
    setHandPosition, 
    setIsHandDetected, 
    setPermissionGranted, 
    permissionGranted,
    setZoomedImageIndex,
    zoomedImageIndex
  } = useStore();
  const [loading, setLoading] = useState(true);
  const lastVideoTimeRef = useRef(-1);
  const requestRef = useRef<number>(0);
  const handLandmarkerRef = useRef<any>(null);

  // Gesture debouncing
  const lastZoomTriggerRef = useRef(0);

  // Initialize MediaPipe Vision
  useEffect(() => {
    const initVision = async () => {
      try {
        const { FilesetResolver, HandLandmarker } = await import(
          "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.0/+esm"
        );

        const vision = await FilesetResolver.forVisionTasks(
          "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.0/wasm"
        );

        handLandmarkerRef.current = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: `https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`,
            delegate: "GPU"
          },
          runningMode: "VIDEO",
          numHands: 1
        });
        
        setLoading(false);
      } catch (error) {
        console.error("Error initializing vision:", error);
      }
    };

    initVision();
  }, []);

  // Request Camera
  useEffect(() => {
    const startWebcam = async () => {
      if (!videoRef.current) return;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ 
            video: { 
                width: 640,
                height: 480,
                facingMode: "user"
            } 
        });
        videoRef.current.srcObject = stream;
        videoRef.current.addEventListener("loadeddata", () => {
             setPermissionGranted(true);
             predictWebcam();
        });
      } catch (err) {
        console.error("Webcam access denied", err);
        setPermissionGranted(false);
      }
    };

    if (!loading) {
        startWebcam();
    }
  }, [loading]);

  const predictWebcam = () => {
    if (!handLandmarkerRef.current || !videoRef.current) return;

    let startTimeMs = performance.now();
    
    if (videoRef.current.currentTime !== lastVideoTimeRef.current) {
        lastVideoTimeRef.current = videoRef.current.currentTime;
        const results = handLandmarkerRef.current.detectForVideo(videoRef.current, startTimeMs);

        if (results.landmarks && results.landmarks.length > 0) {
            setIsHandDetected(true);
            const landmarks = results.landmarks[0];
            const wrist = landmarks[0];
            const thumbTip = landmarks[4];
            const indexTip = landmarks[8];
            
            // 1. Calculate Hand Position (Centroid of Palm)
            const xRaw = landmarks[9].x; // Use Middle Finger MCP as center anchor
            const yRaw = landmarks[9].y;
            
            // Map 0..1 to -1..1 (inverted X for mirror effect)
            const currentX = (xRaw - 0.5) * 2;
            const currentY = -(yRaw - 0.5) * 2;
            
            setHandPosition({ x: currentX, y: currentY });

            // 2. Advanced Gesture Recognition
            const dist = (p1: any, p2: any) => Math.hypot(p1.x - p2.x, p1.y - p2.y);
            
            const isExtended = (tipIdx: number, pipIdx: number) => {
                // Check distance from wrist to tip vs wrist to PIP (Proximal Interphalangeal joint)
                return dist(wrist, landmarks[tipIdx]) > dist(wrist, landmarks[pipIdx]) + 0.05; 
            };

            const indexExt = isExtended(8, 6);
            const middleExt = isExtended(12, 10);
            const ringExt = isExtended(16, 14);
            const pinkyExt = isExtended(20, 18);

            // Gesture Decision Tree
            
            // A. Check for CHAOS (Open Hand)
            // If Middle, Ring, and Pinky are extended, we assume "Open Hand" or "Waving" -> Unleash Chaos
            if (middleExt && ringExt && pinkyExt) {
                setChaosLevel(1);
            } else {
                // B. Precision Mode (Middle/Ring/Pinky are curled) -> Form Tree & Check Photo Gestures
                setChaosLevel(0);

                // Calculate Distance between Thumb Tip and Index Tip
                const pinchDistance = dist(thumbTip, indexTip);

                // "L" Shape or Open Pinch -> Magnify
                // Distance is large (~0.15+ typically) and Index is extended
                if (indexExt && pinchDistance > 0.12) {
                     const now = performance.now();
                     // Only trigger if no image is currently zoomed, or cooldown passed
                     // Use a simple latch: if we are not zoomed, zoom random.
                     if (zoomedImageIndex === null && now - lastZoomTriggerRef.current > 1000) {
                         const rndIndex = Math.floor(Math.random() * IMAGES.length);
                         setZoomedImageIndex(rndIndex);
                         lastZoomTriggerRef.current = now;
                     }
                } 
                // "OK" Sign or Closed Pinch -> Shrink
                // Distance is very small (< 0.05)
                else if (pinchDistance < 0.05) {
                    if (zoomedImageIndex !== null) {
                        setZoomedImageIndex(null);
                    }
                }
            }

        } else {
            setIsHandDetected(false);
        }
    }
    
    requestRef.current = requestAnimationFrame(predictWebcam);
  };

  return (
    <div className="fixed bottom-4 right-4 w-48 h-36 bg-black border-2 border-[#D4AF37] rounded-lg overflow-hidden z-50 shadow-[0_0_15px_#D4AF37] opacity-80 hover:opacity-100 transition-opacity">
        <video 
            ref={videoRef} 
            className="w-full h-full object-cover transform -scale-x-100" 
            autoPlay 
            playsInline
            muted
        />
        {!permissionGranted && !loading && (
             <div className="absolute inset-0 flex items-center justify-center text-xs text-gold text-center p-2">
                 Allow Camera for Magic
             </div>
        )}
        {loading && (
             <div className="absolute inset-0 flex items-center justify-center text-xs text-white">
                 Loading Vision AI...
             </div>
        )}
    </div>
  );
};