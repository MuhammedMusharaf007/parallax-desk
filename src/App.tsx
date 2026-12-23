import { CalibrationModal } from './components/CalibrationModal';
import { EyeCalibrationWizard } from './components/EyeCalibrationWizard';
import { SpatialStage } from './components/SpatialStage';
import { TopHudBar } from './components/TopHudBar';
import { SpatialChamber } from './scene/SpatialChamber';
import { DesktopProvider, useDesktop } from './state/desktopStore';

function DesktopShell() {
  const { theme, calibration, windows, toast, isMobile, mobileActiveWindowId, mobileDepthZ } =
    useDesktop();

  return (
    <div className="app-root">
      <SpatialChamber
        theme={theme}
        screenPresetId={calibration.screenPresetId}
        windows={windows}
        isMobile={isMobile}
        mobileActiveWindowId={mobileActiveWindowId}
        mobileDepthZ={mobileDepthZ}
      />
      <SpatialStage />
      <TopHudBar />
      <CalibrationModal />
      <EyeCalibrationWizard />
      {toast && (
        <div
          className={`desktop-toast ${toast.tone === 'success' ? 'is-success' : toast.tone === 'warn' ? 'is-warn' : ''}`}
          role="status"
          aria-live="polite"
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <DesktopProvider>
      <DesktopShell />
    </DesktopProvider>
  );
}
