-- Zero-cost mode: media can be linked from a public URL instead of uploaded into an R2 bucket.
-- Such rows keep r2_key = '' and store the public file URL in source_url; the media library, captions,
-- approval queue, Buffer publishing and scheduling treat them like any other ready media item.
ALTER TABLE media ADD COLUMN source_url TEXT;
