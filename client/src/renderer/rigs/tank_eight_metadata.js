// Eight-direction tank approved for experimental graphics, 2026-11-29.
// N, NE, E, SE, S, SW, W, NW; hull frames 0..7, connected turret/barrel 8..15.
export const TANK_EIGHT_STRIP = {
  "enabled": true,
  "unit": "tank",
  "image": "/assets/rigs/kriegsia-tank-eight-review-v1/review/tank-neutral.png",
  "imageVersion": "tank-eight-v1",
  "frameWidth": 320,
  "frameHeight": 320,
  "frameColumns": 4,
  "frameCount": 16,
  "idleFrame": 0,
  "directional": {
    "firstFacing": -1.5707963267948966,
    "directionCount": 8,
    "runFrames": 0,
    "firingFrames": 0
  },
  "uprightBillboard": true,
  "worldScale": 0.5,
  "anchorX": 0.5,
  "anchorY": 0.5,
  "frameOrigins": [
    [
      160,
      176
    ],
    [
      160,
      176
    ],
    [
      160,
      176
    ],
    [
      160,
      176
    ],
    [
      160,
      176
    ],
    [
      160,
      176
    ],
    [
      160,
      176
    ],
    [
      160,
      176
    ],
    [
      160,
      176
    ],
    [
      160,
      176
    ],
    [
      160,
      176
    ],
    [
      160,
      176
    ],
    [
      160,
      176
    ],
    [
      160,
      176
    ],
    [
      160,
      176
    ],
    [
      160,
      176
    ]
  ],
  "groundContactShadow": true,
  "poseGeometry": {
    "frameBounds": [
      {
        "x": 124,
        "y": 99,
        "width": 70,
        "height": 124
      },
      {
        "x": 89,
        "y": 97,
        "width": 140,
        "height": 135
      },
      {
        "x": 101,
        "y": 130,
        "width": 130,
        "height": 72
      },
      {
        "x": 95,
        "y": 99,
        "width": 144,
        "height": 138
      },
      {
        "x": 126,
        "y": 105,
        "width": 67,
        "height": 124
      },
      {
        "x": 85,
        "y": 102,
        "width": 137,
        "height": 135
      },
      {
        "x": 92,
        "y": 129,
        "width": 129,
        "height": 73
      },
      {
        "x": 85,
        "y": 92,
        "width": 145,
        "height": 137
      },
      {
        "x": 132,
        "y": 58,
        "width": 57,
        "height": 121
      },
      {
        "x": 127,
        "y": 74,
        "width": 107,
        "height": 103
      },
      {
        "x": 131,
        "y": 119,
        "width": 141,
        "height": 60
      },
      {
        "x": 128,
        "y": 113,
        "width": 113,
        "height": 97
      },
      {
        "x": 132,
        "y": 120,
        "width": 58,
        "height": 122
      },
      {
        "x": 87,
        "y": 115,
        "width": 108,
        "height": 100
      },
      {
        "x": 51,
        "y": 115,
        "width": 141,
        "height": 63
      },
      {
        "x": 76,
        "y": 81,
        "width": 110,
        "height": 103
      }
    ],
    "topByDirection": [
      58,
      74,
      119,
      99,
      105,
      102,
      115,
      81
    ]
  },
  "teamPaint": {
    "baseImage": "/assets/rigs/kriegsia-tank-eight-review-v1/review/tank-fixed.png",
    "paintImage": "/assets/rigs/kriegsia-tank-eight-review-v1/review/tank-paint.png"
  },
  "targetColorAdjustment": {
    "brightness": 100,
    "saturation": 100,
    "hue": 100
  },
  "muzzleOffsets": [
    [
      0.2094631548701817,
      -58.17713384101866
    ],
    [
      33.352371811305225,
      -50.07385586095856
    ],
    [
      54.87812554296579,
      -16.554347468766675
    ],
    [
      37.406350494542686,
      15.159733305751177
    ],
    [
      0,
      32.25560732867753
    ],
    [
      -33.848383665776794,
      17.59940191342565
    ],
    [
      -54.17971511804054,
      -16.300114353188153
    ],
    [
      -40.203631426101694,
      -45.25154549158971
    ]
  ],
  "tankDirectionalParts": true,
  "rotationPivot": [
    0.25,
    0,
    1.56
  ],
  "worldPerMetre": 11
};
