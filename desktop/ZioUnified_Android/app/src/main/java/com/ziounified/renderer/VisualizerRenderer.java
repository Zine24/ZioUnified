package com.ziounified.renderer;

import android.opengl.GLES20;
import android.opengl.GLSurfaceView;
import android.opengl.Matrix;
import android.util.Log;

import com.ziounified.model.FeederAssignment;
import com.ziounified.model.GCodePath;
import com.ziounified.model.StlModel;

import java.nio.FloatBuffer;
import java.nio.ShortBuffer;

import javax.microedition.khronos.egl.EGLConfig;
import javax.microedition.khronos.opengles.GL10;

public class VisualizerRenderer implements GLSurfaceView.Renderer {

    private final OrbitCamera camera = new OrbitCamera();

    private StlModel stlModel;
    private GCodePath gcodePath;
    private FeederAssignment[] feederColors;

    private int meshProgram;
    private int lineProgram;

    private int meshVbo;
    private int meshNormalVbo;
    private int meshIndexCount;
    private boolean meshLoaded;

    private int moveLineVbo;
    private int moveLineCount;
    private int travelLineVbo;
    private int travelLineCount;
    private boolean gcodeLoaded;

    public VisualizerRenderer() {
        feederColors = FeederAssignment.DEFAULT_FEEDERS;
    }

    public void setStlModel(StlModel model) {
        this.stlModel = model;
        this.meshLoaded = false;
    }

    public void setGCodePath(GCodePath path) {
        this.gcodePath = path;
        this.gcodeLoaded = false;
    }

    public void setFeederColors(FeederAssignment[] colors) {
        this.feederColors = colors;
    }

    public OrbitCamera getCamera() { return camera; }

    @Override
    public void onSurfaceCreated(GL10 gl, EGLConfig config) {
        GLES20.glClearColor(0.12f, 0.12f, 0.12f, 1.0f);
        GLES20.glEnable(GLES20.GL_DEPTH_TEST);
        GLES20.glEnable(GLES20.GL_CULL_FACE);

        meshProgram = createShaderProgram(MESH_VERTEX_SHADER, MESH_FRAGMENT_SHADER);
        lineProgram = createShaderProgram(LINE_VERTEX_SHADER, LINE_FRAGMENT_SHADER);
    }

    @Override
    public void onSurfaceChanged(GL10 gl, int width, int height) {
        GLES20.glViewport(0, 0, width, height);
        camera.setSize(width, height);
    }

    @Override
    public void onDrawFrame(GL10 gl) {
        GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT | GLES20.GL_DEPTH_BUFFER_BIT);
        camera.update();

        if (stlModel != null && !meshLoaded) loadMesh();
        if (gcodePath != null && !gcodeLoaded) loadGCode();

        float[] mvp = camera.getMVPMatrix();
        float[] normal = camera.getNormalMatrix();
        float[] view = camera.getViewMatrix();
        float[] proj = camera.getProjMatrix();

        if (meshLoaded) drawMesh(mvp, normal);
        if (gcodeLoaded) drawGCode(mvp);
    }

    private void loadMesh() {
        if (stlModel.triangleCount == 0) { meshLoaded = true; return; }

        int[] vbos = new int[2];
        GLES20.glGenBuffers(2, vbos, 0);

        float[] verts = stlModel.vertices;
        FloatBuffer vb = FloatBuffer.wrap(verts);
        GLES20.glBindBuffer(GLES20.GL_ARRAY_BUFFER, vbos[0]);
        GLES20.glBufferData(GLES20.GL_ARRAY_BUFFER, verts.length * 4, vb, GLES20.GL_STATIC_DRAW);

        float[] norms = stlModel.normals;
        FloatBuffer nb = FloatBuffer.wrap(norms);
        GLES20.glBindBuffer(GLES20.GL_ARRAY_BUFFER, vbos[1]);
        GLES20.glBufferData(GLES20.GL_ARRAY_BUFFER, norms.length * 4, nb, GLES20.GL_STATIC_DRAW);

        meshVbo = vbos[0];
        meshNormalVbo = vbos[1];
        meshIndexCount = stlModel.triangleCount * 3;
        meshLoaded = true;
    }

    private void drawMesh(float[] mvp, float[] normal) {
        GLES20.glUseProgram(meshProgram);

        int posHandle = GLES20.glGetAttribLocation(meshProgram, "aPosition");
        int normHandle = GLES20.glGetAttribLocation(meshProgram, "aNormal");
        int mvpHandle = GLES20.glGetUniformLocation(meshProgram, "uMVP");
        int normalHandle = GLES20.glGetUniformLocation(meshProgram, "uNormalMatrix");
        int colorHandle = GLES20.glGetUniformLocation(meshProgram, "uColor");
        int lightHandle = GLES20.glGetUniformLocation(meshProgram, "uLightDir");

        GLES20.glUniformMatrix4fv(mvpHandle, 1, false, mvp, 0);
        GLES20.glUniformMatrix4fv(normalHandle, 1, false, normal, 0);
        GLES20.glUniform3f(lightHandle, 0.5f, 1.0f, 0.3f);

        GLES20.glBindBuffer(GLES20.GL_ARRAY_BUFFER, meshVbo);
        GLES20.glEnableVertexAttribArray(posHandle);
        GLES20.glVertexAttribPointer(posHandle, 3, GLES20.GL_FLOAT, false, 0, 0);

        GLES20.glBindBuffer(GLES20.GL_ARRAY_BUFFER, meshNormalVbo);
        GLES20.glEnableVertexAttribArray(normHandle);
        GLES20.glVertexAttribPointer(normHandle, 3, GLES20.GL_FLOAT, false, 0, 0);

        if (feederColors != null && feederColors.length > 0 && stlModel.triangleCount > 10) {
            drawColoredMesh(colorHandle);
        } else {
            GLES20.glUniform3f(colorHandle, 0.8f, 0.8f, 0.8f);
            GLES20.glDrawArrays(GLES20.GL_TRIANGLES, 0, meshIndexCount);
        }

        GLES20.glDisableVertexAttribArray(posHandle);
        GLES20.glDisableVertexAttribArray(normHandle);
        GLES20.glBindBuffer(GLES20.GL_ARRAY_BUFFER, 0);
    }

    private void drawColoredMesh(int colorHandle) {
        int triCount = stlModel.triangleCount;
        int feadersToShow = Math.min(feederColors.length, 4);
        if (feadersToShow == 0) { feadersToShow = 1; }

        int trisPerFeeder = triCount / feadersToShow;
        for (int f = 0; f < feadersToShow; f++) {
            int start = f * trisPerFeeder * 3;
            int count = (f == feadersToShow - 1) ? (triCount - f * trisPerFeeder) * 3 : trisPerFeeder * 3;
            if (count <= 0) break;

            FeederAssignment fa = feederColors[f];
            GLES20.glUniform3f(colorHandle, fa.r, fa.g, fa.b);
            GLES20.glDrawArrays(GLES20.GL_TRIANGLES, start, count);
        }
    }

    private void loadGCode() {
        if (gcodePath.moveCount == 0 && gcodePath.travelCount == 0) { gcodeLoaded = true; return; }

        int[] vbos = new int[2];
        GLES20.glGenBuffers(2, vbos, 0);

        if (gcodePath.moveCount > 0) {
            FloatBuffer mb = FloatBuffer.wrap(gcodePath.moveVertices);
            GLES20.glBindBuffer(GLES20.GL_ARRAY_BUFFER, vbos[0]);
            GLES20.glBufferData(GLES20.GL_ARRAY_BUFFER, gcodePath.moveVertices.length * 4, mb, GLES20.GL_STATIC_DRAW);
            moveLineCount = gcodePath.moveCount;
        }

        if (gcodePath.travelCount > 0) {
            FloatBuffer tb = FloatBuffer.wrap(gcodePath.travelVertices);
            GLES20.glBindBuffer(GLES20.GL_ARRAY_BUFFER, vbos[1]);
            GLES20.glBufferData(GLES20.GL_ARRAY_BUFFER, gcodePath.travelVertices.length * 4, tb, GLES20.GL_STATIC_DRAW);
            travelLineCount = gcodePath.travelCount;
        }

        moveLineVbo = vbos[0];
        travelLineVbo = vbos[1];
        gcodeLoaded = true;
    }

    private void drawGCode(float[] mvp) {
        GLES20.glUseProgram(lineProgram);
        int posHandle = GLES20.glGetAttribLocation(lineProgram, "aPosition");
        int mvpHandle = GLES20.glGetUniformLocation(lineProgram, "uMVP");
        int colorHandle = GLES20.glGetUniformLocation(lineProgram, "uColor");
        GLES20.glUniformMatrix4fv(mvpHandle, 1, false, mvp, 0);

        if (moveLineCount > 0) {
            GLES20.glBindBuffer(GLES20.GL_ARRAY_BUFFER, moveLineVbo);
            GLES20.glEnableVertexAttribArray(posHandle);
            GLES20.glVertexAttribPointer(posHandle, 3, GLES20.GL_FLOAT, false, 0, 0);
            GLES20.glUniform3f(colorHandle, 0.2f, 0.8f, 1.0f);
            GLES20.glDrawArrays(GLES20.GL_LINES, 0, moveLineCount * 2);
            GLES20.glDisableVertexAttribArray(posHandle);
        }

        if (travelLineCount > 0) {
            GLES20.glBindBuffer(GLES20.GL_ARRAY_BUFFER, travelLineVbo);
            GLES20.glEnableVertexAttribArray(posHandle);
            GLES20.glVertexAttribPointer(posHandle, 3, GLES20.GL_FLOAT, false, 0, 0);
            GLES20.glUniform3f(colorHandle, 0.3f, 0.3f, 0.3f);
            GLES20.glDrawArrays(GLES20.GL_LINES, 0, travelLineCount * 2);
            GLES20.glDisableVertexAttribArray(posHandle);
        }

        GLES20.glBindBuffer(GLES20.GL_ARRAY_BUFFER, 0);
    }

    private int createShaderProgram(String vertexSrc, String fragmentSrc) {
        int vertexShader = GLES20.glCreateShader(GLES20.GL_VERTEX_SHADER);
        GLES20.glShaderSource(vertexShader, vertexSrc);
        GLES20.glCompileShader(vertexShader);
        int[] compiled = new int[1];
        GLES20.glGetShaderiv(vertexShader, GLES20.GL_COMPILE_STATUS, compiled, 0);
        if (compiled[0] == 0) { Log.e("ZioGL", "VS: " + GLES20.glGetShaderInfoLog(vertexShader)); return 0; }

        int fragmentShader = GLES20.glCreateShader(GLES20.GL_FRAGMENT_SHADER);
        GLES20.glShaderSource(fragmentShader, fragmentSrc);
        GLES20.glCompileShader(fragmentShader);
        GLES20.glGetShaderiv(fragmentShader, GLES20.GL_COMPILE_STATUS, compiled, 0);
        if (compiled[0] == 0) { Log.e("ZioGL", "FS: " + GLES20.glGetShaderInfoLog(fragmentShader)); return 0; }

        int program = GLES20.glCreateProgram();
        GLES20.glAttachShader(program, vertexShader);
        GLES20.glAttachShader(program, fragmentShader);
        GLES20.glLinkProgram(program);
        return program;
    }

    private static final String MESH_VERTEX_SHADER =
        "uniform mat4 uMVP;\n" +
        "uniform mat4 uNormalMatrix;\n" +
        "attribute vec3 aPosition;\n" +
        "attribute vec3 aNormal;\n" +
        "varying vec3 vNormal;\n" +
        "void main() {\n" +
        "  vNormal = normalize(mat3(uNormalMatrix) * aNormal);\n" +
        "  gl_Position = uMVP * vec4(aPosition, 1.0);\n" +
        "}";

    private static final String MESH_FRAGMENT_SHADER =
        "precision mediump float;\n" +
        "uniform vec3 uColor;\n" +
        "uniform vec3 uLightDir;\n" +
        "varying vec3 vNormal;\n" +
        "void main() {\n" +
        "  float diff = max(dot(normalize(vNormal), normalize(uLightDir)), 0.15);\n" +
        "  gl_FragColor = vec4(uColor * diff, 1.0);\n" +
        "}";

    private static final String LINE_VERTEX_SHADER =
        "uniform mat4 uMVP;\n" +
        "attribute vec3 aPosition;\n" +
        "void main() {\n" +
        "  gl_Position = uMVP * vec4(aPosition, 1.0);\n" +
        "}";

    private static final String LINE_FRAGMENT_SHADER =
        "precision mediump float;\n" +
        "uniform vec3 uColor;\n" +
        "void main() {\n" +
        "  gl_FragColor = vec4(uColor, 1.0);\n" +
        "}";
}
