package app.beatcut.mobile;

import android.content.Context;
import android.media.AudioFormat;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.net.Uri;

import java.io.File;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;

final class VideoAudio {
    private static final long MAX_BYTES = 48L * 1024 * 1024;
    private static final int MAX_SECONDS = 180;
    private static final long TIMEOUT_US = 10_000;

    private VideoAudio() {}

    static File extract(Context context, Uri uri) throws IOException {
        MediaExtractor extractor = new MediaExtractor();
        MediaCodec decoder = null;
        File wav = null;
        boolean complete = false;
        try {
            extractor.setDataSource(context, uri, null);
            MediaFormat source = null;
            for (int track = 0; track < extractor.getTrackCount(); track++) {
                MediaFormat format = extractor.getTrackFormat(track);
                String mime = format.getString(MediaFormat.KEY_MIME);
                if (mime != null && mime.startsWith("audio/")) {
                    extractor.selectTrack(track);
                    source = format;
                    break;
                }
            }
            if (source == null) throw new IOException("В видео нет звуковой дорожки.");
            if (source.containsKey(MediaFormat.KEY_DURATION) && source.getLong(MediaFormat.KEY_DURATION) > MAX_SECONDS * 1_000_000L) {
                throw new IOException("Выбери видео со звуком длиной до трёх минут.");
            }
            decoder = MediaCodec.createDecoderByType(source.getString(MediaFormat.KEY_MIME));
            decoder.configure(source, null, null, 0);
            decoder.start();
            wav = File.createTempFile("beatcut-video-", ".wav", context.getCacheDir());
            try (RandomAccessFile output = new RandomAccessFile(wav, "rw")) {
                decodePcm(extractor, decoder, output);
            }
            complete = true;
            return wav;
        } finally {
            try {
                if (decoder != null) decoder.release();
            } finally {
                extractor.release();
                if (!complete && wav != null) wav.delete();
            }
        }
    }

    private static void decodePcm(MediaExtractor extractor, MediaCodec decoder, RandomAccessFile file) throws IOException {
        file.write(new byte[44]);
        int sampleRate = 0;
        int channels = 0;
        byte[] chunk = new byte[8192];
        MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
        long written = 0;
        boolean fedAll = false;
        boolean done = false;
        long lastProgress = android.os.SystemClock.elapsedRealtime();
        while (!done) {
            if (Thread.currentThread().isInterrupted() || android.os.SystemClock.elapsedRealtime() - lastProgress > 8_000) {
                throw new IOException("Не удалось прочитать звук из этого видео.");
            }
            if (!fedAll) {
                int index = decoder.dequeueInputBuffer(TIMEOUT_US);
                if (index >= 0) {
                    ByteBuffer input = decoder.getInputBuffer(index);
                    if (input == null) throw new IOException("Не удалось прочитать данные видео.");
                    input.clear();
                    int size = extractor.readSampleData(input, 0);
                    fedAll = size < 0;
                    if (fedAll) decoder.queueInputBuffer(index, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                    else {
                        decoder.queueInputBuffer(index, 0, size, Math.max(0, extractor.getSampleTime()), 0);
                        extractor.advance();
                    }
                    lastProgress = android.os.SystemClock.elapsedRealtime();
                }
            }
            int index = decoder.dequeueOutputBuffer(info, TIMEOUT_US);
            if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                MediaFormat format = decoder.getOutputFormat();
                int rate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE);
                int count = format.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
                int encoding = format.containsKey(MediaFormat.KEY_PCM_ENCODING)
                    ? format.getInteger(MediaFormat.KEY_PCM_ENCODING) : AudioFormat.ENCODING_PCM_16BIT;
                if (count < 1 || count > 2 || rate < 8000 || rate > 192000 || encoding != AudioFormat.ENCODING_PCM_16BIT
                    || (written > 0 && (rate != sampleRate || count != channels))) {
                    throw new IOException("Для импорта выбери видео с моно- или стереозвуком.");
                }
                sampleRate = rate;
                channels = count;
            } else if (index >= 0) {
                try {
                    if (info.size > 0 && (info.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0) {
                        if (sampleRate == 0 || channels == 0) throw new IOException("Не удалось определить формат звука.");
                        long maximum = Math.min(MAX_BYTES - 44, (long) MAX_SECONDS * sampleRate * channels * 2);
                        if (written + info.size > maximum) throw new IOException("Звук из видео должен быть до трёх минут и 48 МБ.");
                        ByteBuffer output = decoder.getOutputBuffer(index);
                        if (output == null) throw new IOException("Не удалось получить звук из видео.");
                        output.position(info.offset);
                        output.limit(info.offset + info.size);
                        while (output.hasRemaining()) {
                            int length = Math.min(output.remaining(), chunk.length);
                            output.get(chunk, 0, length);
                            file.write(chunk, 0, length);
                        }
                        written += info.size;
                    }
                    done = (info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0;
                } finally {
                    decoder.releaseOutputBuffer(index, false);
                }
                lastProgress = android.os.SystemClock.elapsedRealtime();
            }
        }
        if (written == 0 || written % (channels * 2) != 0) throw new IOException("В видео не удалось найти читаемый звук.");
        ByteBuffer header = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN);
        header.putInt(0x46464952).putInt(36 + (int) written).putInt(0x45564157).putInt(0x20746d66);
        header.putInt(16).putShort((short) 1).putShort((short) channels).putInt(sampleRate);
        header.putInt(sampleRate * channels * 2).putShort((short) (channels * 2)).putShort((short) 16);
        header.putInt(0x61746164).putInt((int) written);
        file.seek(0);
        file.write(header.array());
    }
}
