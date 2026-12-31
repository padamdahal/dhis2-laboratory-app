import React, { useEffect } from "react";
import {
  Button,
  ButtonStrip,
  Card,
  Center,
  Layer,
  ModalActions,
  ModalContent,
  ModalTitle,
} from "@dhis2/ui";

/**
 * DHIS2 UI blocking layer z-index (above HeaderBar at 1000 and any sticky view headers).
 */
const BLOCKING_LAYER_Z_INDEX = 2000;

interface ConfirmModalProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  open,
  title,
  message,
  confirmLabel = "Confirm",
  destructive = false,
  onConfirm,
  onCancel,
}) => {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <Layer
      level={BLOCKING_LAYER_Z_INDEX}
      translucent
      onBackdropClick={onCancel}
      dataTest="lab-confirm-layer"
    >
      <Center position="middle">
        <aside
          role="dialog"
          aria-modal="true"
          data-test="lab-confirm-modal"
          className="w-[420px] max-w-[calc(100vw-32px)]"
        >
          <Card>
            <div className="p-6 flex flex-col">
              <ModalTitle>{title}</ModalTitle>
              <ModalContent>
                <p className="text-[13.5px] text-[#4c5c62] m-0 leading-relaxed">{message}</p>
              </ModalContent>
              <ModalActions>
                <ButtonStrip end>
                  <Button secondary onClick={onCancel}>
                    Cancel
                  </Button>
                  <Button
                    primary={!destructive}
                    destructive={destructive}
                    onClick={onConfirm}
                    dataTest="lab-confirm-action"
                  >
                    {confirmLabel}
                  </Button>
                </ButtonStrip>
              </ModalActions>
            </div>
          </Card>
        </aside>
      </Center>
    </Layer>
  );
};
