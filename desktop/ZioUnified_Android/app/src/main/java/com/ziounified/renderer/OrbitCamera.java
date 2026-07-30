package com.ziounified.renderer;

public class OrbitCamera {
    private float azimuth = 0.5f;
    private float elevation = 0.4f;
    private float distance = 3.5f;
    private float targetX = 0, targetY = 0, targetZ = 0;

    private final float[] viewMatrix = new float[16];
    private final float[] projMatrix = new float[16];
    private final float[] mvpMatrix = new float[16];
    private final float[] normalMatrix = new float[16];
    private int width, height;

    public void setSize(int w, int h) {
        this.width = w;
        this.height = h;
        float ratio = (float) w / h;
        android.opengl.Matrix.perspectiveM(projMatrix, 0, 45f, ratio, 0.1f, 100f);
    }

    public void rotate(float dx, float dy) {
        azimuth += dx;
        elevation += dy;
        if (elevation > 1.5f) elevation = 1.5f;
        if (elevation < -1.5f) elevation = -1.5f;
    }

    public void zoom(float amount) {
        distance -= amount;
        if (distance < 0.5f) distance = 0.5f;
        if (distance > 20f) distance = 20f;
    }

    public void update() {
        float eyex = targetX + distance * (float) (Math.cos(elevation) * Math.sin(azimuth));
        float eyey = targetY + distance * (float) Math.sin(elevation);
        float eyez = targetZ + distance * (float) (Math.cos(elevation) * Math.cos(azimuth));

        android.opengl.Matrix.setLookAtM(viewMatrix, 0,
                eyex, eyey, eyez,
                targetX, targetY, targetZ,
                0, 1, 0);

        android.opengl.Matrix.multiplyMM(mvpMatrix, 0, projMatrix, 0, viewMatrix, 0);

        android.opengl.Matrix.setIdentityM(normalMatrix, 0);
        android.opengl.Matrix.multiplyMM(normalMatrix, 0, viewMatrix, 0, normalMatrix, 0);
    }

    public float[] getMVPMatrix() { return mvpMatrix; }
    public float[] getViewMatrix() { return viewMatrix; }
    public float[] getProjMatrix() { return projMatrix; }
    public float[] getNormalMatrix() { return normalMatrix; }
}
