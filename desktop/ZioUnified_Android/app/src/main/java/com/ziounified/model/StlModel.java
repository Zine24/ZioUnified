package com.ziounified.model;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.util.ArrayList;

public class StlModel {
    public float[] vertices;
    public float[] normals;
    public int triangleCount;

    public StlModel(float[] vertices, float[] normals, int triangleCount) {
        this.vertices = vertices;
        this.normals = normals;
        this.triangleCount = triangleCount;
    }

    public static StlModel parse(InputStream is) throws IOException {
        byte[] header = new byte[80];
        is.read(header);
        byte[] countBytes = new byte[4];
        is.read(countBytes);
        int triCount = ((countBytes[0] & 0xFF) << 0) | ((countBytes[1] & 0xFF) << 8)
                | ((countBytes[2] & 0xFF) << 16) | ((countBytes[3] & 0xFF) << 24);

        if (triCount > 0 && triCount < 10000000) {
            return parseBinary(is, triCount);
        }
        return parseAscii(is);
    }

    private static StlModel parseBinary(InputStream is, int triCount) throws IOException {
        float[] verts = new float[triCount * 9];
        float[] norms = new float[triCount * 3];
        byte[] triData = new byte[50];

        for (int i = 0; i < triCount; i++) {
            int read = is.read(triData);
            if (read < 50) break;

            ByteBuffer bb = ByteBuffer.wrap(triData).order(ByteOrder.LITTLE_ENDIAN);
            norms[i * 3] = bb.getFloat();
            norms[i * 3 + 1] = bb.getFloat();
            norms[i * 3 + 2] = bb.getFloat();

            for (int v = 0; v < 3; v++) {
                verts[i * 9 + v * 3] = bb.getFloat();
                verts[i * 9 + v * 3 + 1] = bb.getFloat();
                verts[i * 9 + v * 3 + 2] = bb.getFloat();
            }
        }

        float cx = 0, cy = 0, cz = 0;
        int count = triCount * 3;
        for (int i = 0; i < count; i++) { cx += verts[i * 3]; cy += verts[i * 3 + 1]; cz += verts[i * 3 + 2]; }
        cx /= count; cy /= count; cz /= count;

        float maxExtent = 1;
        for (int i = 0; i < count; i++) {
            float dx = Math.abs(verts[i * 3] - cx);
            float dy = Math.abs(verts[i * 3 + 1] - cy);
            float dz = Math.abs(verts[i * 3 + 2] - cz);
            if (dx > maxExtent) maxExtent = dx;
            if (dy > maxExtent) maxExtent = dy;
            if (dz > maxExtent) maxExtent = dz;
        }

        for (int i = 0; i < count; i++) {
            verts[i * 3] = (verts[i * 3] - cx) / maxExtent;
            verts[i * 3 + 1] = (verts[i * 3 + 1] - cy) / maxExtent;
            verts[i * 3 + 2] = (verts[i * 3 + 2] - cz) / maxExtent;
        }

        return new StlModel(verts, norms, triCount);
    }

    private static StlModel parseAscii(InputStream is) throws IOException {
        BufferedReader br = new BufferedReader(new InputStreamReader(is));
        ArrayList<Float> vertList = new ArrayList<Float>();
        ArrayList<Float> normList = new ArrayList<Float>();
        String line;
        float nx = 0, ny = 0, nz = 0;

        while ((line = br.readLine()) != null) {
            line = line.trim().toLowerCase();
            if (line.startsWith("facet normal")) {
                String[] parts = line.split("\\s+");
                if (parts.length >= 5) {
                    nx = Float.parseFloat(parts[2]);
                    ny = Float.parseFloat(parts[3]);
                    nz = Float.parseFloat(parts[4]);
                }
            } else if (line.startsWith("vertex")) {
                String[] parts = line.split("\\s+");
                if (parts.length >= 4) {
                    vertList.add(Float.parseFloat(parts[1]));
                    vertList.add(Float.parseFloat(parts[2]));
                    vertList.add(Float.parseFloat(parts[3]));
                }
                int vertCount = vertList.size() / 3;
                if (vertCount % 3 == 0) {
                    normList.add(nx); normList.add(ny); normList.add(nz);
                }
            }
        }

        int triCount = vertList.size() / 9;
        float[] verts = new float[vertList.size()];
        float[] norms = new float[triCount * 3];
        for (int i = 0; i < vertList.size(); i++) verts[i] = vertList.get(i);
        for (int i = 0; i < normList.size(); i++) norms[i] = normList.get(i);

        int count = triCount * 3;
        if (count == 0) return new StlModel(new float[0], new float[0], 0);

        float cx = 0, cy = 0, cz = 0;
        for (int i = 0; i < count; i++) { cx += verts[i * 3]; cy += verts[i * 3 + 1]; cz += verts[i * 3 + 2]; }
        cx /= count; cy /= count; cz /= count;

        float maxExtent = 1;
        for (int i = 0; i < count; i++) {
            float dx = Math.abs(verts[i * 3] - cx); if (dx > maxExtent) maxExtent = dx;
            float dy = Math.abs(verts[i * 3 + 1] - cy); if (dy > maxExtent) maxExtent = dy;
            float dz = Math.abs(verts[i * 3 + 2] - cz); if (dz > maxExtent) maxExtent = dz;
        }

        for (int i = 0; i < count; i++) {
            verts[i * 3] = (verts[i * 3] - cx) / maxExtent;
            verts[i * 3 + 1] = (verts[i * 3 + 1] - cy) / maxExtent;
            verts[i * 3 + 2] = (verts[i * 3 + 2] - cz) / maxExtent;
        }

        return new StlModel(verts, norms, triCount);
    }

    public FloatBuffer getVertexBuffer() {
        ByteBuffer bb = ByteBuffer.allocateDirect(vertices.length * 4);
        bb.order(ByteOrder.nativeOrder());
        FloatBuffer fb = bb.asFloatBuffer();
        fb.put(vertices);
        fb.position(0);
        return fb;
    }

    public FloatBuffer getNormalBuffer() {
        ByteBuffer bb = ByteBuffer.allocateDirect(normals.length * 4);
        bb.order(ByteOrder.nativeOrder());
        FloatBuffer fb = bb.asFloatBuffer();
        fb.put(normals);
        fb.position(0);
        return fb;
    }
}
