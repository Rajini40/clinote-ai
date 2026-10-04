ALTER TABLE public.consultations ALTER COLUMN status SET DEFAULT 'Pending';
ALTER TABLE public.consultations ADD CONSTRAINT consultations_status_check
  CHECK (status IN ('Pending','Uploading','Transcribing','Generating SOAP','Review','Completed','Failed'));