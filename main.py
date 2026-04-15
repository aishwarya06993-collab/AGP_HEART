import threading
import webbrowser
from app import app

def open_browser():
    webbrowser.open('http://127.0.0.1:5000')

if __name__ == '__main__':
    print('Heart Disease Detection System')
    print('Open: http://127.0.0.1:5000')
    threading.Timer(1.5, open_browser).start()
    app.run(debug=False, port=5000)
