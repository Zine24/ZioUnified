package com.ziounified.model;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.util.ArrayList;

public class GCodePath {
    public float[] moveVertices;
    public int moveCount;
    public float[] travelVertices;
    public int travelCount;

    public float minX = Float.MAX_VALUE, maxX = -Float.MAX_VALUE;
    public float minY = Float.MAX_VALUE, maxY = -Float.MAX_VALUE;
    public float minZ = Float.MAX_VALUE, maxZ = -Float.MAX_VALUE;

    public int[] layerMoves;
    public float[] layerHeights;

    public GCodePath(float[] moveVerts, int moveCount, float[] travelVerts, int travelCount,
                     int[] layerMoves, float[] layerHeights) {
        this.moveVertices = moveVerts;
        this.moveCount = moveCount;
        this.travelVertices = travelVerts;
        this.travelCount = travelCount;
        this.layerMoves = layerMoves;
        this.layerHeights = layerHeights;
    }

    public static GCodePath parse(InputStream is) throws IOException {
        BufferedReader br = new BufferedReader(new InputStreamReader(is));
        ArrayList<Float> moveList = new ArrayList<Float>();
        ArrayList<Float> travelList = new ArrayList<Float>();
        ArrayList<Integer> layerMoveList = new ArrayList<Integer>();
        ArrayList<Float> layerHeightList = new ArrayList<Float>();

        float x = 0, y = 0, z = 0;
        float lastX = 0, lastY = 0, lastZ = 0;
        boolean extruding = false;
        float minX = Float.MAX_VALUE, maxX = -Float.MAX_VALUE;
        float minY = Float.MAX_VALUE, maxY = -Float.MAX_VALUE;
        float minZ = Float.MAX_VALUE, maxZ = -Float.MAX_VALUE;
        int layerCount = 0;
        float currentLayerZ = 0;

        String line;
        while ((line = br.readLine()) != null) {
            line = line.trim();
            if (line.length() == 0 || line.startsWith(";")) continue;

            boolean hasX = false, hasY = false, hasZ = false, hasE = false;
            float nx = x, ny = y, nz = z, ne = 0;

            String upper = line.toUpperCase();
            if (!upper.startsWith("G0") && !upper.startsWith("G1") && !upper.startsWith("G92"))
                continue;

            String[] parts = line.split("\\s+");
            for (String p : parts) {
                if (p.length() < 2) continue;
                char axis = p.charAt(0);
                try {
                    float val = Float.parseFloat(p.substring(1));
                    if (axis == 'X') { nx = val; hasX = true; }
                    else if (axis == 'Y') { ny = val; hasY = true; }
                    else if (axis == 'Z') { nz = val; hasZ = true; }
                    else if (axis == 'E') { ne = val; hasE = true; }
                } catch (NumberFormatException e) {}
            }

            if (hasZ) {
                if (Math.abs(nz - currentLayerZ) > 0.01f) {
                    currentLayerZ = nz;
                    layerHeightList.add(currentLayerZ);
                    layerMoveList.add(moveList.size() / 6);
                    layerCount++;
                }
            }

            if (upper.startsWith("G92")) {
                x = nx; y = ny; z = nz;
                continue;
            }

            extruding = hasE && ne > 0;

            if (hasX || hasY || hasZ) {
                float dx = nx - lastX, dy = ny - lastY, dz = nz - lastZ;
                float dist = (float) Math.sqrt(dx * dx + dy * dy + dz * dz);
                if (dist < 0.001f) { x = nx; y = ny; z = nz; continue; }

                ArrayList<Float> target = extruding ? moveList : travelList;
                target.add(lastX); target.add(lastY); target.add(lastZ);
                target.add(nx); target.add(ny); target.add(nz);

                if (nx < minX) minX = nx; if (nx > maxX) maxX = nx;
                if (ny < minY) minY = ny; if (ny > maxY) maxY = ny;
                if (nz < minZ) minZ = nz; if (nz > maxZ) maxZ = nz;

                lastX = nx; lastY = ny; lastZ = nz;
                x = nx; y = ny; z = nz;
            }
        }

        float cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, cz = (minZ + maxZ) / 2;
        float rangeX = maxX - minX, rangeY = maxY - minY, rangeZ = maxZ - minZ;
        float maxRange = Math.max(rangeX, Math.max(rangeY, rangeZ));
        if (maxRange < 1) maxRange = 1;

        for (int i = 0; i < moveList.size(); i += 6) {
            moveList.set(i, (moveList.get(i) - cx) / maxRange);
            moveList.set(i + 1, (moveList.get(i + 1) - cy) / maxRange);
            moveList.set(i + 2, (moveList.get(i + 2) - cz) / maxRange);
            moveList.set(i + 3, (moveList.get(i + 3) - cx) / maxRange);
            moveList.set(i + 4, (moveList.get(i + 4) - cy) / maxRange);
            moveList.set(i + 5, (moveList.get(i + 5) - cz) / maxRange);
        }
        for (int i = 0; i < travelList.size(); i += 6) {
            travelList.set(i, (travelList.get(i) - cx) / maxRange);
            travelList.set(i + 1, (travelList.get(i + 1) - cy) / maxRange);
            travelList.set(i + 2, (travelList.get(i + 2) - cz) / maxRange);
            travelList.set(i + 3, (travelList.get(i + 3) - cx) / maxRange);
            travelList.set(i + 4, (travelList.get(i + 4) - cy) / maxRange);
            travelList.set(i + 5, (travelList.get(i + 5) - cz) / maxRange);
        }

        float[] mArr = new float[moveList.size()];
        for (int i = 0; i < moveList.size(); i++) mArr[i] = moveList.get(i);
        float[] tArr = new float[travelList.size()];
        for (int i = 0; i < travelList.size(); i++) tArr[i] = travelList.get(i);
        int[] lArr = new int[layerMoveList.size()];
        for (int i = 0; i < layerMoveList.size(); i++) lArr[i] = layerMoveList.get(i);
        float[] lhArr = new float[layerHeightList.size()];
        for (int i = 0; i < layerHeightList.size(); i++) lhArr[i] = layerHeightList.get(i);

        return new GCodePath(mArr, moveList.size() / 6, tArr, travelList.size() / 6, lArr, lhArr);
    }
}
