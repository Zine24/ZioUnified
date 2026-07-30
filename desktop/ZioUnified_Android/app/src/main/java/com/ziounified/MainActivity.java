package com.ziounified;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.DialogInterface;
import android.opengl.GLSurfaceView;
import android.os.Bundle;
import android.os.Handler;
import android.text.TextUtils;
import android.view.LayoutInflater;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.widget.AdapterView;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.SeekBar;
import android.view.SurfaceView;
import android.widget.TabHost;
import android.widget.TextView;

import com.ziounified.model.FeederAssignment;
import com.ziounified.model.GCodePath;
import com.ziounified.model.StlModel;
import com.ziounified.network.MjpegInputStream;
import com.ziounified.network.ZioHttpClient;
import com.ziounified.renderer.OrbitCamera;
import com.ziounified.renderer.VisualizerRenderer;

import java.io.InputStream;
import java.util.ArrayList;

public class MainActivity extends Activity {

    private TabHost tabHost;
    private TextView statusText;
    private EditText ipInput;
    private Button connectBtn;

    private SurfaceView cameraSurface;
    private TextView streamStatus;

    private GLSurfaceView glSurface;
    private VisualizerRenderer renderer;

    private LinearLayout feederList;
    private LinearLayout colorGrid;

    private EditText consoleInput;
    private Button consoleSend;
    private ListView consoleLog;
    private ArrayAdapter<String> logAdapter;
    private ArrayList<String> logLines;

    private String baseUrl;
    private boolean connected = false;
    private MjpegInputStream mjpegStream;
    private Thread streamThread;
    private final Handler uiHandler = new Handler();
    private ZioHttpClient http;

    private FeederAssignment[] feederColors = FeederAssignment.DEFAULT_FEEDERS;
    private float moveStep = 10;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);

        http = new ZioHttpClient();
        initViews();
        initTabs();
        initDashboard();
        initFeeders();
        initControls();
        initConsole();
        initVisualizer();
        initSdBrowser();
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (glSurface != null) glSurface.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (glSurface != null) glSurface.onResume();
    }

    private void initViews() {
        statusText = (TextView) findViewById(R.id.statusText);
        ipInput = (EditText) findViewById(R.id.ipInput);
        connectBtn = (Button) findViewById(R.id.connectBtn);

        connectBtn.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                if (connected) disconnect();
                else connect();
            }
        });
    }

    private void initTabs() {
        tabHost = (TabHost) findViewById(android.R.id.tabhost);
        tabHost.setup();
        tabHost.addTab(tabHost.newTabSpec("dashboard").setIndicator("Info").setContent(R.id.tabDashboard));
        tabHost.addTab(tabHost.newTabSpec("camera").setIndicator("Camera").setContent(R.id.tabCamera));
        tabHost.addTab(tabHost.newTabSpec("feeders").setIndicator("Feeders").setContent(R.id.tabFeeders));
        tabHost.addTab(tabHost.newTabSpec("controls").setIndicator("Controls").setContent(R.id.tabControls));
        tabHost.addTab(tabHost.newTabSpec("console").setIndicator("Console").setContent(R.id.tabConsole));
        tabHost.addTab(tabHost.newTabSpec("3d").setIndicator("3D View").setContent(R.id.tabVisualizer));
        tabHost.addTab(tabHost.newTabSpec("sd").setIndicator("SD Card").setContent(R.id.tabSd));
    }

    // ==================== CONNECTION ====================

    private void connect() {
        String ip = ipInput.getText().toString().trim();
        if (TextUtils.isEmpty(ip)) return;

        if (!ip.startsWith("http://")) ip = "http://" + ip;
        if (!ip.contains(":")) ip = ip + ":9999";

        baseUrl = ip;
        connected = true;
        connectBtn.setText("Disconnect");
        statusText.setText("Connecting...");
        tabHost.setCurrentTab(1);
        startStream();
        requestStatus();
    }

    private void disconnect() {
        connected = false;
        stopStream();
        baseUrl = null;
        connectBtn.setText("Connect");
        statusText.setText("Disconnected");
        streamStatus.setText(R.string.no_stream);
    }

    // ==================== DASHBOARD ====================

    private TextView dashHotend, dashBed, dashPosition, dashFan, dashStatus;

    private void initDashboard() {
        dashHotend = (TextView) findViewById(R.id.dashHotend);
        dashBed = (TextView) findViewById(R.id.dashBed);
        dashPosition = (TextView) findViewById(R.id.dashPosition);
        dashFan = (TextView) findViewById(R.id.dashFan);
        dashStatus = (TextView) findViewById(R.id.dashStatus);

        Button refresh = (Button) findViewById(R.id.btnRefreshStatus);
        refresh.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) { requestStatus(); }
        });

        Button estop = (Button) findViewById(R.id.btnEmergencyStop);
        estop.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) { sendGCode("M112"); }
        });
    }

    private void requestStatus() {
        if (baseUrl == null) return;
        new Thread(new Runnable() {
            @Override
            public void run() {
                String resp = http.get(baseUrl + "/feeder/status");
                if (resp != null) {
                    final String r = resp;
                    uiHandler.post(new Runnable() {
                        @Override
                        public void run() {
                            dashStatus.setText(r.length() > 50 ? r.substring(0, 50) + "..." : r);
                            statusText.setText("Online");
                        }
                    });
                }
            }
        }).start();
    }

    // ==================== CAMERA STREAM ====================

    private void startStream() {
        stopStream();
        if (baseUrl == null) return;

        streamThread = new Thread(new Runnable() {
            @Override
            public void run() {
                mjpegStream = new MjpegInputStream(baseUrl + "/stream", cameraSurface, uiHandler,
                        new MjpegInputStream.StreamCallback() {
                            @Override public void onConnected() {
                                uiHandler.post(new Runnable() {
                                    @Override public void run() {
                                        statusText.setText("Streaming");
                                        streamStatus.setText("");
                                    }
                                });
                            }
                            @Override public void onDisconnected() {
                                uiHandler.post(new Runnable() {
                                    @Override public void run() {
                                        if (connected) {
                                            statusText.setText("Reconnecting...");
                                            streamStatus.setText("Stream lost");
                                        }
                                    }
                                });
                            }
                        });
                mjpegStream.run();
            }
        });
        streamThread.setDaemon(true);
        streamThread.start();
    }

    private void stopStream() {
        if (mjpegStream != null) { mjpegStream.stop(); mjpegStream = null; }
        if (streamThread != null) { streamThread.interrupt(); streamThread = null; }
    }

    // ==================== FEEDERS ====================

    private void initFeeders() {
        cameraSurface = (SurfaceView) findViewById(R.id.cameraSurface);
        streamStatus = (TextView) findViewById(R.id.streamStatus);
        feederList = (LinearLayout) findViewById(R.id.feederList);

        for (int i = 0; i < 4; i++) {
            final View item = LayoutInflater.from(this).inflate(R.layout.feeder_item, feederList, false);
            ((TextView) item.findViewById(R.id.feederLabel)).setText("Feeder " + i);
            final int fid = i;

            item.findViewById(R.id.btnLoad).setOnTouchListener(new View.OnTouchListener() {
                private int actionDownId;
                @Override
                public boolean onTouch(View v, MotionEvent ev) {
                    switch (ev.getActionMasked()) {
                        case MotionEvent.ACTION_DOWN:
                            v.setAlpha(0.6f);
                            actionDownId = ev.getPointerId(ev.getActionIndex());
                            moveFeeder(fid, 0, 999);
                            return true;
                        case MotionEvent.ACTION_UP:
                        case MotionEvent.ACTION_CANCEL:
                            v.setAlpha(1.0f);
                            if (ev.getPointerId(ev.getActionIndex()) == actionDownId)
                                stopFeeder(fid);
                            return true;
                    }
                    return true;
                }
            });

            item.findViewById(R.id.btnUnload).setOnTouchListener(new View.OnTouchListener() {
                private int actionDownId;
                @Override
                public boolean onTouch(View v, MotionEvent ev) {
                    switch (ev.getActionMasked()) {
                        case MotionEvent.ACTION_DOWN:
                            v.setAlpha(0.6f);
                            actionDownId = ev.getPointerId(ev.getActionIndex());
                            moveFeeder(fid, 999, 0);
                            return true;
                        case MotionEvent.ACTION_UP:
                        case MotionEvent.ACTION_CANCEL:
                            v.setAlpha(1.0f);
                            if (ev.getPointerId(ev.getActionIndex()) == actionDownId)
                                stopFeeder(fid);
                            return true;
                    }
                    return true;
                }
            });

            item.findViewById(R.id.btnPurge).setOnTouchListener(new View.OnTouchListener() {
                private int actionDownId;
                @Override
                public boolean onTouch(View v, MotionEvent ev) {
                    switch (ev.getActionMasked()) {
                        case MotionEvent.ACTION_DOWN:
                            v.setAlpha(0.6f);
                            actionDownId = ev.getPointerId(ev.getActionIndex());
                            moveFeeder(fid, 80, 120);
                            return true;
                        case MotionEvent.ACTION_UP:
                        case MotionEvent.ACTION_CANCEL:
                            v.setAlpha(1.0f);
                            if (ev.getPointerId(ev.getActionIndex()) == actionDownId)
                                stopFeeder(fid);
                            return true;
                    }
                    return true;
                }
            });

            feederList.addView(item);
        }
    }

    private void stopFeeder(final int feeder) {
        if (baseUrl == null) return;
        new Thread(new Runnable() {
            @Override public void run() {
                http.get(baseUrl + "/feeder/abort");
            }
        }).start();
    }

    private void moveFeeder(final int feeder, final int retract, final int advance) {
        if (baseUrl == null) return;
        new Thread(new Runnable() {
            @Override public void run() {
                http.get(baseUrl + "/feeder/move?n=" + feeder + "&r=" + retract + "&a=" + advance);
            }
        }).start();
    }

    // ==================== CONTROLS ====================

    private void initControls() {
        final Button[] stepBtns = {
            (Button) findViewById(R.id.btnStep1),
            (Button) findViewById(R.id.btnStep10),
            (Button) findViewById(R.id.btnStep100),
            (Button) findViewById(R.id.btnStepCustom)
        };
        final float[] stepVals = {0.1f, 1f, 10f, 100f};
        final TextView stepLabel = (TextView) findViewById(R.id.ctrlStepLabel);

        for (int i = 0; i < stepBtns.length; i++) {
            final float val = stepVals[i];
            stepBtns[i].setOnClickListener(new View.OnClickListener() {
                @Override public void onClick(View v) {
                    moveStep = val;
                    stepLabel.setText("Step: " + val + " mm");
                }
            });
        }

        findViewById(R.id.btnHomeAll).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { sendGCode("G28"); }
        });
        findViewById(R.id.btnHomeX).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { sendGCode("G28 X0"); }
        });
        findViewById(R.id.btnHomeY).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { sendGCode("G28 Y0"); }
        });
        findViewById(R.id.btnHomeZ).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { sendGCode("G28 Z0"); }
        });

        findViewById(R.id.btnXPlus).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { sendGCode("G91\nG1 X" + moveStep + " F3000\nG90"); }
        });
        findViewById(R.id.btnXMinus).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { sendGCode("G91\nG1 X-" + moveStep + " F3000\nG90"); }
        });
        findViewById(R.id.btnYPlus).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { sendGCode("G91\nG1 Y" + moveStep + " F3000\nG90"); }
        });
        findViewById(R.id.btnYMinus).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { sendGCode("G91\nG1 Y-" + moveStep + " F3000\nG90"); }
        });
        findViewById(R.id.btnZUp).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { sendGCode("G91\nG1 Z" + moveStep + " F600\nG90"); }
        });
        findViewById(R.id.btnZDown).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { sendGCode("G91\nG1 Z-" + moveStep + " F600\nG90"); }
        });

        findViewById(R.id.btnExtrude).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                String len = ((EditText) findViewById(R.id.extrudeLength)).getText().toString();
                sendGCode("G91\nG1 E" + (TextUtils.isEmpty(len) ? "50" : len) + " F300\nG90");
            }
        });
        findViewById(R.id.btnRetract).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                String len = ((EditText) findViewById(R.id.extrudeLength)).getText().toString();
                sendGCode("G91\nG1 E-" + (TextUtils.isEmpty(len) ? "50" : len) + " F300\nG90");
            }
        });

        findViewById(R.id.btnSetHotend).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                String t = ((EditText) findViewById(R.id.setHotendTemp)).getText().toString();
                sendGCode("M104 S" + (TextUtils.isEmpty(t) ? "200" : t));
            }
        });
        findViewById(R.id.btnCoolHotend).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { sendGCode("M104 S0"); }
        });
        findViewById(R.id.btnSetBed).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                String t = ((EditText) findViewById(R.id.setBedTemp)).getText().toString();
                sendGCode("M140 S" + (TextUtils.isEmpty(t) ? "60" : t));
            }
        });
        findViewById(R.id.btnCoolBed).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { sendGCode("M140 S0"); }
        });

        final SeekBar fanSlider = (SeekBar) findViewById(R.id.fanSlider);
        final TextView fanVal = (TextView) findViewById(R.id.fanValue);
        fanSlider.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override public void onProgressChanged(SeekBar seekBar, int v, boolean f) { fanVal.setText(String.valueOf(v)); }
            @Override public void onStartTrackingTouch(SeekBar seekBar) {}
            @Override public void onStopTrackingTouch(SeekBar seekBar) {}
        });
        findViewById(R.id.btnSetFan).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { sendGCode("M106 S" + fanSlider.getProgress()); }
        });

        findViewById(R.id.btnPausePrint).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { sendGCode("M25"); }
        });
        findViewById(R.id.btnResumePrint).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { sendGCode("M24"); }
        });
    }

    // ==================== CONSOLE ====================

    private void initConsole() {
        consoleInput = (EditText) findViewById(R.id.consoleInput);
        consoleSend = (Button) findViewById(R.id.btnConsoleSend);
        consoleLog = (ListView) findViewById(R.id.consoleLog);
        logLines = new ArrayList<String>();
        logAdapter = new ArrayAdapter<String>(this, android.R.layout.simple_list_item_1, logLines);
        consoleLog.setAdapter(logAdapter);

        consoleSend.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { sendConsoleCommand(); }
        });

        consoleInput.setOnEditorActionListener(new TextView.OnEditorActionListener() {
            @Override
            public boolean onEditorAction(TextView v, int actionId, android.view.KeyEvent event) {
                if (actionId == android.view.inputmethod.EditorInfo.IME_ACTION_SEND) {
                    sendConsoleCommand(); return true;
                }
                return false;
            }
        });
    }

    private void sendConsoleCommand() {
        final String cmd = consoleInput.getText().toString().trim();
        if (TextUtils.isEmpty(cmd)) return;
        logLines.add("> " + cmd);
        logAdapter.notifyDataSetChanged();
        consoleInput.setText("");
        sendGCode(cmd);
    }

    // ==================== G-CODE SENDER ====================

    private void sendGCode(final String gcode) {
        logLines.add(">> " + gcode);
        logAdapter.notifyDataSetChanged();

        if (baseUrl == null) return;
        new Thread(new Runnable() {
            @Override public void run() {
                String resp = http.get(baseUrl + "/gcode?cmd=" + gcode.replace(" ", "%20").replace("\n", "%0A"));
                if (resp != null) {
                    final String r = resp;
                    uiHandler.post(new Runnable() {
                        @Override public void run() {
                            logLines.add("<< " + r);
                            logAdapter.notifyDataSetChanged();
                        }
                    });
                }
            }
        }).start();
    }

    // ==================== 3D VISUALIZER ====================

    private void initVisualizer() {
        glSurface = (GLSurfaceView) findViewById(R.id.glSurface);
        colorGrid = (LinearLayout) findViewById(R.id.colorGrid);

        renderer = new VisualizerRenderer();
        glSurface.setEGLContextClientVersion(2);
        glSurface.setRenderer(renderer);
        glSurface.setRenderMode(GLSurfaceView.RENDERMODE_WHEN_DIRTY);

        final OrbitCamera cam = renderer.getCamera();
        glSurface.setOnTouchListener(new View.OnTouchListener() {
            private float lastX, lastY;
            private long lastTap;

            @Override
            public boolean onTouch(View v, MotionEvent event) {
                switch (event.getAction()) {
                    case MotionEvent.ACTION_DOWN:
                        lastX = event.getX(); lastY = event.getY(); lastTap = System.currentTimeMillis();
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        float dx = (event.getX() - lastX) * 0.005f;
                        float dy = (event.getY() - lastY) * 0.005f;
                        if (event.getPointerCount() == 1) cam.rotate(dx, dy);
                        else cam.zoom(dy * 5);
                        lastX = event.getX(); lastY = event.getY();
                        glSurface.requestRender();
                        return true;
                    case MotionEvent.ACTION_UP:
                        if (System.currentTimeMillis() - lastTap < 200) glSurface.requestRender();
                        return true;
                }
                return false;
            }
        });

        findViewById(R.id.btnResetView).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { glSurface.requestRender(); }
        });
        findViewById(R.id.btnLoadStl).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { loadStlFile(); }
        });
        findViewById(R.id.btnLoadGcode).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { loadGCodeFile(); }
        });

        initColorGrid();
    }

    private void loadStlFile() {
        new AlertDialog.Builder(this)
            .setTitle("Load STL")
            .setMessage("Place an STL file in /sdcard/ZioUnified/model.stl")
            .setPositiveButton("Try", new DialogInterface.OnClickListener() {
                @Override public void onClick(DialogInterface d, int w) {
                    new Thread(new Runnable() {
                        @Override public void run() {
                            try {
                                InputStream is = new java.io.FileInputStream("/sdcard/ZioUnified/model.stl");
                                final StlModel model = StlModel.parse(is);
                                is.close();
                                uiHandler.post(new Runnable() {
                                    @Override public void run() {
                                        renderer.setStlModel(model);
                                        glSurface.requestRender();
                                        logLines.add("STL loaded: " + model.triangleCount + " triangles");
                                        logAdapter.notifyDataSetChanged();
                                    }
                                });
                            } catch (Exception e) {
                                uiHandler.post(new Runnable() {
                                    @Override public void run() {
                                        logLines.add("STL error: " + e.getMessage());
                                        logAdapter.notifyDataSetChanged();
                                    }
                                });
                            }
                        }
                    }).start();
                }
            })
            .setNegativeButton("Cancel", null)
            .show();
    }

    private void loadGCodeFile() {
        new AlertDialog.Builder(this)
            .setTitle("Load GCode")
            .setMessage("Place a G-Code file in /sdcard/ZioUnified/model.gcode")
            .setPositiveButton("Try", new DialogInterface.OnClickListener() {
                @Override public void onClick(DialogInterface d, int w) {
                    new Thread(new Runnable() {
                        @Override public void run() {
                            try {
                                InputStream is = new java.io.FileInputStream("/sdcard/ZioUnified/model.gcode");
                                final GCodePath path = GCodePath.parse(is);
                                is.close();
                                uiHandler.post(new Runnable() {
                                    @Override public void run() {
                                        renderer.setGCodePath(path);
                                        renderer.setStlModel(null);
                                        glSurface.requestRender();
                                        logLines.add("GCode loaded: " + path.moveCount + " moves");
                                        logAdapter.notifyDataSetChanged();
                                    }
                                });
                            } catch (Exception e) {
                                uiHandler.post(new Runnable() {
                                    @Override public void run() {
                                        logLines.add("GCode error: " + e.getMessage());
                                        logAdapter.notifyDataSetChanged();
                                    }
                                });
                            }
                        }
                    }).start();
                }
            })
            .setNegativeButton("Cancel", null)
            .show();
    }

    private void initColorGrid() {
        colorGrid.removeAllViews();
        for (int i = 0; i < feederColors.length; i++) {
            final int fi = i;
            final FeederAssignment fa = feederColors[i];
            final LinearLayout row = new LinearLayout(this);
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setPadding(4, 4, 4, 4);

            final View colorSwatch = new View(this);
            colorSwatch.setLayoutParams(new LinearLayout.LayoutParams(36, 36));
            colorSwatch.setBackgroundColor(
                android.graphics.Color.rgb((int)(fa.r*255), (int)(fa.g*255), (int)(fa.b*255)));
            row.addView(colorSwatch);

            final TextView label = new TextView(this);
            label.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            label.setText("Feeder " + i + ": " + fa.materialName);
            label.setTextColor(0xFFFFFFFF);
            label.setPadding(8, 0, 0, 0);
            row.addView(label);

            final Button pickBtn = new Button(this);
            pickBtn.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
            pickBtn.setText("Change");
            pickBtn.setTextColor(0xFFFFFFFF);
            pickBtn.setBackgroundColor(0xFF1976D2);
            row.addView(pickBtn);

            pickBtn.setOnClickListener(new View.OnClickListener() {
                @Override public void onClick(View v) {
                    new AlertDialog.Builder(MainActivity.this)
                        .setTitle("Feeder " + fi + " color")
                        .setItems(new String[]{"PLA", "PETG", "TPU", "PolyCarb", "Custom"}, new DialogInterface.OnClickListener() {
                            @Override public void onClick(DialogInterface d, int w) {
                                String[] names = {"PLA", "PETG", "TPU", "PolyCarb", "Custom"};
                                float[][] colors = {
                                    {1,0,0.6f}, {0,0.94f,1}, {1,0.8f,0}, {0,1,0.4f}, {0.5f,0.5f,0.5f}
                                };
                                fa.materialName = names[w];
                                fa.r = colors[w][0]; fa.g = colors[w][1]; fa.b = colors[w][2];
                                colorSwatch.setBackgroundColor(
                                    android.graphics.Color.rgb((int)(fa.r*255), (int)(fa.g*255), (int)(fa.b*255)));
                                label.setText("Feeder " + fi + ": " + fa.materialName);
                                renderer.setFeederColors(feederColors);
                                glSurface.requestRender();
                            }
                        }).show();
                }
            });

            colorGrid.addView(row);
        }
    }

    // ==================== SD CARD BROWSER ====================

    private ListView sdFileList;
    private ArrayAdapter<String> sdAdapter;
    private ArrayList<String> sdFiles;
    private String sdDir = "/";
    private Button btnSdGcodes, btnSdModels, btnSdLoad, btnSdRefresh;
    private TextView sdPath;

    private void initSdBrowser() {
        sdFileList = (ListView) findViewById(R.id.sdFileList);
        sdPath = (TextView) findViewById(R.id.sdPath);
        sdFiles = new ArrayList<String>();
        sdAdapter = new ArrayAdapter<String>(this, android.R.layout.simple_list_item_1, sdFiles);
        sdFileList.setAdapter(sdAdapter);

        btnSdRefresh = (Button) findViewById(R.id.btnSdRefresh);
        btnSdGcodes = (Button) findViewById(R.id.btnSdGcodes);
        btnSdModels = (Button) findViewById(R.id.btnSdModels);
        btnSdLoad = (Button) findViewById(R.id.btnSdLoad);

        btnSdRefresh.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { listSdDir(sdDir); }
        });

        btnSdGcodes.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { sdDir = "/gcodes"; sdPath.setText(sdDir); listSdDir(sdDir); }
        });

        btnSdModels.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { sdDir = "/models"; sdPath.setText(sdDir); listSdDir(sdDir); }
        });

        btnSdLoad.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { loadSelectedFromSd(); }
        });

        sdFileList.setOnItemClickListener(new AdapterView.OnItemClickListener() {
            @Override
            public void onItemClick(AdapterView<?> parent, View view, int position, long id) {
                for (int i = 0; i < parent.getChildCount(); i++)
                    parent.getChildAt(i).setBackgroundColor(0x00000000);
                view.setBackgroundColor(0x331976D2);
                sdFileList.setSelection(position);
                sdFileList.setTag(position);
            }
        });
    }

    private void listSdDir(final String dir) {
        if (baseUrl == null) return;
        new Thread(new Runnable() {
            @Override public void run() {
                String resp = http.get(baseUrl + "/gcode?cmd=M20%20" + dir.replace("/", "%2F"));
                if (resp != null) {
                    final String r = resp;
                    uiHandler.post(new Runnable() {
                        @Override public void run() {
                            sdFiles.clear();
                            String[] lines = r.split("\n");
                            for (String l : lines) {
                                l = l.trim();
                                if (l.startsWith("/") || l.endsWith(".gcode") || l.endsWith(".gco")
                                    || l.endsWith(".stl") || l.endsWith(".bin") || l.endsWith(".json")) {
                                    sdFiles.add(l);
                                }
                            }
                            if (sdFiles.isEmpty()) sdFiles.add("(empty)");
                            sdAdapter.notifyDataSetChanged();
                        }
                    });
                }
            }
        }).start();
    }

    private void loadSelectedFromSd() {
        Integer pos = (Integer) sdFileList.getTag();
        if (pos == null || pos >= sdFiles.size()) return;
        String file = sdFiles.get(pos);

        if (file.endsWith(".stl")) {
            new Thread(new Runnable() {
                @Override public void run() {
                    try {
                        String url = baseUrl + "/gcode?cmd=M23%20" + sdDir + "/" + file
                                   + "%0AM24";
                        http.get(url);
                        uiHandler.post(new Runnable() {
                            @Override public void run() {
                                logLines.add("Printing: " + file);
                                logAdapter.notifyDataSetChanged();
                            }
                        });
                    } catch (Exception e) {
                        uiHandler.post(new Runnable() {
                            @Override public void run() {
                                logLines.add("Error: " + e.getMessage());
                                logAdapter.notifyDataSetChanged();
                            }
                        });
                    }
                }
            }).start();
        } else if (file.endsWith(".gcode") || file.endsWith(".gco")) {
            new Thread(new Runnable() {
                @Override public void run() {
                    try {
                        String url = baseUrl + "/gcode?cmd=M23%20" + sdDir + "/" + file
                                   + "%0AM24";
                        http.get(url);
                        uiHandler.post(new Runnable() {
                            @Override public void run() {
                                logLines.add("Printing: " + file);
                                logAdapter.notifyDataSetChanged();
                            }
                        });
                    } catch (Exception e) {
                        uiHandler.post(new Runnable() {
                            @Override public void run() {
                                logLines.add("Error: " + e.getMessage());
                                logAdapter.notifyDataSetChanged();
                            }
                        });
                    }
                }
            }).start();
        }
    }

    @Override
    protected void onDestroy() {
        disconnect();
        super.onDestroy();
    }
}
