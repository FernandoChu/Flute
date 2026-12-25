import ModalOverlay from "../ModalOverlay";

/** Asks first, because generating the audio of a lesson can be expensive */
export default function GenerateAudioDialog({
  onClose,
  onGenerate,
}: {
  onClose: () => void;
  onGenerate: () => void;
}) {
  return (
    <ModalOverlay onClose={onClose}>
      <div className="max-w-[380px] rounded-[10px] border border-rule bg-paper p-6 shadow-[var(--shadow-lg)]">
        <div className="display mb-2 text-[20px] font-medium text-ink">
          Generate audio?
        </div>
        <p className="mb-4 mt-0 text-[13px] leading-[1.5] text-ink-soft">
          This will use your TTS API to generate audio for the entire chapter
          text. Depending on the length of the chapter and your provider, this
          can be expensive.
        </p>
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="btn">
            Cancel
          </button>
          <button
            onClick={() => {
              onClose();
              onGenerate();
            }}
            className="btn btn-primary"
          >
            Generate
          </button>
        </div>
      </div>
    </ModalOverlay>
  );
}
