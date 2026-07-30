package com.ziounified.model;

public class FeederAssignment {
    public int feederId;
    public String materialName;
    public float r, g, b;
    public float zMin, zMax;
    public boolean active;

    public FeederAssignment(int feederId, String name, float r, float g, float b) {
        this.feederId = feederId;
        this.materialName = name;
        this.r = r;
        this.g = g;
        this.b = b;
        this.zMin = Float.NEGATIVE_INFINITY;
        this.zMax = Float.POSITIVE_INFINITY;
        this.active = true;
    }

    public static final FeederAssignment[] DEFAULT_FEEDERS = {
        new FeederAssignment(0, "PLA",      1.0f, 0.0f, 0.6f),
        new FeederAssignment(1, "PETG",     0.0f, 0.94f, 1.0f),
        new FeederAssignment(2, "TPU",      1.0f, 0.8f, 0.0f),
        new FeederAssignment(3, "PolyCarb", 0.0f, 1.0f, 0.4f),
    };
}
